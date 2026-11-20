import { VALID_ATTACHMENT_TYPES } from '../core/event-model.js';
import { MAX_ATTACHMENT_SIZE, validateAttachmentFile } from '../data/event-attachment-upload-service.js';

/**
 * Split a stored event date value into the `date` / `time` strings the form
 * inputs expect.
 *
 * The rest of M-Events treats stored values as naive *local* wall-clock strings
 * (e.g. "2026-09-10T15:00" or, for all-day events, "2026-09-10"). The form must
 * read them back the same way, otherwise a timed event drifts every edit:
 * deriving the date from `toISOString()` (UTC) while deriving the time from
 * `getHours()` (local) puts the two fields on different calendar days whenever
 * the local offset crosses midnight.
 *
 * - Date-only values are returned verbatim (parsing them as a Date would treat
 *   them as UTC midnight and shift the day in non-UTC timezones).
 * - Everything else is parsed once, and BOTH the date and the time are taken
 *   from the same local reference so the value round-trips unchanged.
 */
export function splitDateTimeValue(value) {
  const raw = String(value ?? '').trim();
  if (!raw) {
    return { date: '', time: '' };
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return { date: raw, time: '' };
  }

  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return { date: '', time: '' };
  }

  const pad = (input) => String(input).padStart(2, '0');
  return {
    date: `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`,
    time: `${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`
  };
}

export function populateEventForm(form, event = {}) {
  const values = event || {};

  form.elements.title.value = values.title || '';
  form.elements.description.value = values.description || '';
  form.elements.allDay.checked = Boolean(values.allDay);
  form.elements.locationName.value = values.location?.name || '';
  form.elements.locationAddress.value = values.location?.address || '';
  form.elements.category.value = values.category || '';
  form.elements.registrationUrl.value = values.registrationUrl || '';
  form.elements.status.value = values.status || 'draft';
  form.elements.slug.value = values.slug || '';
  form.elements.role.value = values.role || '';
  form.elements.lastEntry.value = values.lastEntry || '';
  form.elements.details.value = Array.isArray(values.details) ? values.details.join('\n') : '';
  form.elements.calendarPoster.checked = Boolean(values.calendarPoster);
  form.dataset.attachment = JSON.stringify(values.attachment || null);

  // Parse and populate date/time fields. Stored values are naive local strings,
  // so both parts are read from the same local reference (see splitDateTimeValue).
  if (values.start) {
    const { date, time } = splitDateTimeValue(values.start);
    if (date) {
      form.elements.startDate.value = date;
    }
    if (!values.allDay && time) {
      form.elements.startTime.value = time;
    }
  }

  if (values.end) {
    const { date, time } = splitDateTimeValue(values.end);
    if (date) {
      form.elements.endDate.value = date;
    }
    if (!values.allDay && time) {
      form.elements.endTime.value = time;
    }
  }
}

export function readEventForm(form) {
  const formData = new FormData(form);

  const title = String(formData.get('title') || '').trim();
  const startDate = String(formData.get('startDate') || '').trim();
  const startTime = String(formData.get('startTime') || '').trim();
  const endDate = String(formData.get('endDate') || '').trim();
  const endTime = String(formData.get('endTime') || '').trim();
  const allDay = formData.get('allDay') === 'on';
  const category = String(formData.get('category') || '').trim();
  const defaultCategory = form.querySelector('input[name="category"]')?.dataset.default || 'General';

  // Keep all-day values date-only so the data model does not invent a time.
  let start = '';
  if (startDate) {
    if (allDay) {
      start = startDate;
    } else {
      start = startTime ? `${startDate}T${startTime}` : `${startDate}T00:00`;
    }
  }

  let end = '';
  if (endDate) {
    if (allDay) {
      end = endDate;
    } else {
      end = endTime ? `${endDate}T${endTime}` : `${endDate}T23:59`;
    }
  }

  return {
    title,
    description: String(formData.get('description') || '').trim(),
    start,
    end,
    allDay,
    location: {
      name: String(formData.get('locationName') || '').trim(),
      address: String(formData.get('locationAddress') || '').trim()
    },
    category: category || defaultCategory,
    registrationUrl: String(formData.get('registrationUrl') || '').trim(),
    status: String(formData.get('status') || 'draft'),
    slug: String(formData.get('slug') || '').trim(),
    role: String(formData.get('role') || '').trim(),
    lastEntry: String(formData.get('lastEntry') || '').trim(),
    details: String(formData.get('details') || '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
    calendarPoster: formData.get('calendarPoster') === 'on',
    attachment: form.dataset.attachment ? JSON.parse(form.dataset.attachment) : null,
    attachmentFile: form._attachmentFile || null,
    attachmentRemoved: form.dataset.attachmentRemoved === 'true'
  };
}

export function createEventForm({ event = null, initialStartDate = '', onSubmit, onCancel } = {}) {
  const form = document.createElement('form');
  form.className = 'event-form';
  form.dataset.mode = event ? 'edit' : 'add';
  form.dataset.unsavedChanges = 'false';
  form.dataset.attachment = JSON.stringify(event?.attachment || null);
  form.dataset.attachmentRemoved = 'false';
  
  const formConfig = globalThis.M_EVENTS_CONFIG || {};
  const categoryOptions = Array.isArray(formConfig.categories) && formConfig.categories.length
    ? formConfig.categories
    : ['General', 'Conference', 'Workshop', 'Meeting', 'Social', 'Other'];
  const defaultCategory = formConfig.defaultCategory || categoryOptions[0] || 'General';
  const escapeAttr = (value) => String(value).replace(/[&"<>]/g, (c) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' })[c]);
  
  form.innerHTML = `
    <div class="form-grid">
      <label class="full-width">
        <span>Title *</span>
        <input name="title" type="text" required placeholder="Event title" />
        <span class="form-error" data-field="title" hidden></span>
      </label>

      <label>
        <span>Status</span>
        <select name="status">
          <option value="draft">Draft</option>
          <option value="published">Published</option>
          <option value="cancelled">Cancelled</option>
          <option value="archived">Archived</option>
        </select>
      </label>

      <label class="checkbox-row full-width">
        <input name="allDay" type="checkbox" />
        <span>All-day event</span>
      </label>

      <label class="full-width">
        <span>Description</span>
        <textarea name="description" rows="4" placeholder="Event details..."></textarea>
      </label>

      <fieldset class="date-time-fieldset">
        <legend>Start Date & Time</legend>
        <label>
          <span>Start Date *</span>
          <input name="startDate" type="date" required data-type="date" />
          <span class="form-error" data-field="startDate" hidden></span>
        </label>
        <label class="start-time-control">
          <span>Start Time</span>
          <input name="startTime" type="time" data-type="time" />
        </label>
      </fieldset>

      <fieldset class="date-time-fieldset">
        <legend>End Date & Time</legend>
        <label>
          <span>End Date</span>
          <input name="endDate" type="date" data-type="date" />
          <span class="form-error" data-field="endDate" hidden></span>
        </label>
        <label class="end-time-control">
          <span>End Time</span>
          <input name="endTime" type="time" data-type="time" />
          <span class="form-error" data-field="endTime" hidden></span>
        </label>
      </fieldset>

      <label>
        <span>Location</span>
        <input name="locationName" type="text" placeholder="Event venue" />
      </label>

      <label>
        <span>Address</span>
        <input name="locationAddress" type="text" placeholder="Full address" />
      </label>

      <label>
        <span>Category</span>
        <input name="category" type="text" list="event-category-options" placeholder="Default: General" data-default="${defaultCategory}" />
        <datalist id="event-category-options">
          ${categoryOptions.map((option) => `<option value="${escapeAttr(option)}"></option>`).join('')}
        </datalist>
        <small>Leave blank for default (${defaultCategory})</small>
      </label>

      <label class="full-width">
        <span>Registration URL</span>
        <input name="registrationUrl" type="url" placeholder="https://..." />
        <span class="form-error" data-field="registrationUrl" hidden></span>
      </label>

      <label>
        <span>Role line</span>
        <input name="role" type="text" maxlength="160" placeholder="e.g. Hosted by PMA Consulting LLC" />
        <small>Optional. Shown in the event details popup.</small>
      </label>

      <label>
        <span>Last entry</span>
        <input name="lastEntry" type="text" maxlength="40" placeholder="e.g. 9:40 PM" />
        <small>Optional. Latest admission time; doesn't change the end time.</small>
      </label>

      <label class="full-width">
        <span>Details</span>
        <textarea name="details" rows="3" placeholder="One item per line (lineup, admission notes...)"></textarea>
        <small>Optional. Each line becomes a bullet in the event popup.</small>
      </label>

      <label class="full-width">
        <span>Public ID</span>
        <input name="slug" type="text" maxlength="120" pattern="[a-z0-9][a-z0-9\-]*" placeholder="e.g. buddies-spa-halloween-2026" />
        <small>Optional. Lowercase letters, numbers and hyphens. Lets a client site match this event to its own record.</small>
        <span class="form-error" data-field="slug" hidden></span>
      </label>

      <label class="full-width">
        <span>Event Poster / Attachment</span>
        <input name="attachment" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" />
        <small>JPEG, PNG, WebP, or PDF up to ${MAX_ATTACHMENT_SIZE / (1024 * 1024)} MB.</small>
        <span class="attachment-name" data-attachment-name>${event?.attachment ? `Current file: ${event.attachment.name}` : 'No file selected'}</span>
        ${event?.attachment ? '<label class="checkbox-row"><input name="removeAttachment" type="checkbox" /> <span>Remove existing attachment</span></label>' : ''}
        <span class="form-error" data-field="attachment" hidden></span>
        <label class="checkbox-row"><input name="calendarPoster" type="checkbox" /> <span>Use the poster image as the calendar day artwork</span></label>
      </label>
    </div>

    <div class="form-actions">
      <button type="button" class="secondary-action" data-action="cancel">Cancel</button>
      ${event ? `<button type="button" class="danger-action" data-action="cancel-event" title="Mark as cancelled">Cancel Event</button>` : ''}
      ${event?.status === 'published' ? `<button type="button" class="secondary-action" data-action="archive" title="Move to archived">Archive</button>` : ''}
      ${event?.status === 'cancelled' || event?.status === 'archived' ? `<button type="button" class="secondary-action" data-action="restore" title="Restore to draft">Restore</button>` : ''}
      <button type="submit" class="primary-action">Save Event</button>
    </div>
  `;

  // Populate with event data if editing
  if (event) {
    populateEventForm(form, event);
  } else if (initialStartDate) {
    form.elements.startDate.value = initialStartDate;
  }

  // Handle time control visibility based on all-day checkbox
  const allDayCheckbox = form.querySelector('input[name="allDay"]');
  const attachmentInput = form.querySelector('input[name="attachment"]');
  const attachmentName = form.querySelector('[data-attachment-name]');
  const removeAttachment = form.querySelector('input[name="removeAttachment"]');
  const startTimeControl = form.querySelector('.start-time-control');
  const endTimeControl = form.querySelector('.end-time-control');

  function updateTimeControlsVisibility() {
    const isAllDay = allDayCheckbox.checked;
    startTimeControl.style.display = isAllDay ? 'none' : 'block';
    endTimeControl.style.display = isAllDay ? 'none' : 'block';
    
    if (isAllDay) {
      form.querySelector('input[name="startTime"]').value = '';
      form.querySelector('input[name="endTime"]').value = '';
    }
  }

  allDayCheckbox.addEventListener('change', updateTimeControlsVisibility);
  updateTimeControlsVisibility();

  attachmentInput.addEventListener('change', () => {
    const file = attachmentInput.files?.[0] || null;
    const errorElement = form.querySelector('[data-field="attachment"]');
    const message = file ? validateAttachmentFile(file) : '';
    form._attachmentFile = message ? null : file;
    if (message) {
      attachmentInput.value = '';
      attachmentName.textContent = 'No file selected';
      errorElement.textContent = message;
      errorElement.hidden = false;
      return;
    }

    errorElement.hidden = true;
    attachmentName.textContent = file ? `Selected file: ${file.name}` : 'No file selected';
    if (removeAttachment && file) {
      removeAttachment.checked = false;
      form.dataset.attachmentRemoved = 'false';
    }
  });

  removeAttachment?.addEventListener('change', () => {
    form.dataset.attachmentRemoved = String(removeAttachment.checked);
    if (removeAttachment.checked) {
      attachmentInput.value = '';
      form._attachmentFile = null;
      attachmentName.textContent = 'Existing attachment will be removed';
    } else {
      attachmentName.textContent = event?.attachment ? `Current file: ${event.attachment.name}` : 'No file selected';
    }
  });

  // Form change tracking for unsaved changes warning
  form.addEventListener('change', () => {
    form.dataset.unsavedChanges = 'true';
  });

  form.addEventListener('input', () => {
    form.dataset.unsavedChanges = 'true';
  });

  // Validation function
  function validateForm() {
    const errors = {};
    const title = form.querySelector('input[name="title"]').value.trim();
    const startDate = form.querySelector('input[name="startDate"]').value;
    const endDate = form.querySelector('input[name="endDate"]').value;
    const registrationUrl = form.querySelector('input[name="registrationUrl"]').value.trim();
    const attachment = form._attachmentFile;

    // Clear previous errors
    form.querySelectorAll('.form-error').forEach(el => el.hidden = true);

    if (!title) {
      errors.title = 'Event title is required';
    }

    if (!startDate) {
      errors.startDate = 'Start date is required';
    }

    if (endDate && startDate) {
      const start = new Date(startDate + ' 00:00');
      const end = new Date(endDate + ' 23:59');
      
      if (end < start) {
        errors.endDate = 'End date cannot be before start date';
      }

      // Same-day time validation
      if (startDate === endDate) {
        const startTime = form.querySelector('input[name="startTime"]').value;
        const endTime = form.querySelector('input[name="endTime"]').value;

        if (startTime && endTime && endTime <= startTime) {
          errors.endTime = 'End time must be after start time on same day';
        }
      }
    }

    const slug = form.querySelector('input[name="slug"]').value.trim();
    if (slug && !/^[a-z0-9][a-z0-9-]{0,119}$/.test(slug)) {
      errors.slug = 'Use lowercase letters, numbers and hyphens only.';
    }

    if (registrationUrl && !registrationUrl.match(/^https?:\/\/.+/)) {
      errors.registrationUrl = 'URL must start with http:// or https://';
    }

    if (attachment) {
      const attachmentError = validateAttachmentFile(attachment);
      if (attachmentError) {
        errors.attachment = attachmentError;
      }
    }

    // Display errors
    Object.entries(errors).forEach(([field, message]) => {
      const errorEl = form.querySelector(`[data-field="${field}"]`);
      if (errorEl) {
        errorEl.textContent = message;
        errorEl.hidden = false;
      }
    });

    return Object.keys(errors).length === 0;
  }

  // Form submission
  form.addEventListener('submit', async (eventObject) => {
    eventObject.preventDefault();

    if (form.dataset.busy === 'true') {
      return;
    }

    if (!validateForm()) {
      return;
    }

    if (typeof onSubmit === 'function') {
      const payload = readEventForm(form);
      form.dataset.unsavedChanges = 'false';
      form.dataset.busy = 'true';
      form.querySelectorAll('button').forEach((button) => {
        button.disabled = true;
      });

      try {
        await onSubmit(payload);
      } finally {
        form.dataset.busy = 'false';
        form.querySelectorAll('button').forEach((button) => {
          button.disabled = false;
        });
      }
    }
  });

  // Cancel button
  form.querySelector('[data-action="cancel"]').addEventListener('click', (e) => {
    e.preventDefault();

    if (form.dataset.unsavedChanges === 'true') {
      const confirmed = window.confirm('You have unsaved changes. Are you sure you want to discard them?');
      if (!confirmed) {
        return;
      }
    }

    if (typeof onCancel === 'function') {
      onCancel();
    }
  });

  // Cancel Event button (change to cancelled status)
  const cancelEventBtn = form.querySelector('[data-action="cancel-event"]');
  if (cancelEventBtn) {
    cancelEventBtn.addEventListener('click', (e) => {
      e.preventDefault();
      const confirmed = window.confirm('Mark this event as cancelled?');
      if (confirmed) {
        form.querySelector('select[name="status"]').value = 'cancelled';
        form.dispatchEvent(new Event('submit'));
      }
    });
  }

  // Archive button
  const archiveBtn = form.querySelector('[data-action="archive"]');
  if (archiveBtn) {
    archiveBtn.addEventListener('click', (e) => {
      e.preventDefault();
      const confirmed = window.confirm('Archive this event?');
      if (confirmed) {
        form.querySelector('select[name="status"]').value = 'archived';
        form.dispatchEvent(new Event('submit'));
      }
    });
  }

  // Restore button
  const restoreBtn = form.querySelector('[data-action="restore"]');
  if (restoreBtn) {
    restoreBtn.addEventListener('click', (e) => {
      e.preventDefault();
      form.querySelector('select[name="status"]').value = 'draft';
      form.dispatchEvent(new Event('submit'));
    });
  }

  return form;
}
