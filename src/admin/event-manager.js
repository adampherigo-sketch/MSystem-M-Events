import {
  createEvent,
  configureEventProvider,
  deleteEvent,
  getEvents,
  updateEvent
} from '../data/event-repository.js';
import { HttpEventProvider } from '../data/http-event-provider.js';
import { HttpAuthClient } from '../data/http-auth-client.js';
import { SupabaseAuthClient } from '../data/supabase-auth-client.js';
import { SupabaseEventProvider } from '../data/supabase-event-provider.js';
import { getDevelopmentRuntimeConfig } from '../data/runtime-config.js';
import { createHttpEventAttachmentService } from '../data/event-attachment-upload-service.js';
import { createEventForm } from './event-form.js';
import {
  createAdminCalendar,
  filterAdminEvents,
  parseEventDate
} from './admin-calendar.js';

// Toast Notification System
function showToast(message, type = 'info', duration = 3000) {
  const toast = document.createElement('div');
  toast.className = `toast-notification ${type}`;
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');
  toast.setAttribute('aria-atomic', 'true');
  toast.textContent = message;
  document.body.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('removing');
    setTimeout(() => toast.remove(), 300);
  }, duration);
}

const state = {
  filter: 'all',
  sort: 'soonest',
  view: 'list'
};

let adminCalendar = null;
const runtimeConfig = getDevelopmentRuntimeConfig();
const config = globalThis.M_EVENTS_CONFIG || {};
const adminApi = runtimeConfig.adminApi || config.adminApi || '';
const attachmentUploadService = adminApi
  ? createHttpEventAttachmentService({ baseUrl: adminApi, getAccessToken: () => authClient?.getAccessToken() })
  : null;
const isSupabaseMode = Boolean(config.supabaseUrl && config.supabasePublishableKey);
let authClient = null;
const managerPage = document.querySelector('.event-manager-page');
const logoutButton = document.querySelector('#logout');
let authenticatedTenantName = '';

if (isSupabaseMode) {
  managerPage?.classList.add('is-auth-pending');
  authClient = new SupabaseAuthClient({
    url: config.supabaseUrl,
    publishableKey: config.supabasePublishableKey
  });

  configureEventProvider(new SupabaseEventProvider({
    url: config.supabaseUrl,
    publishableKey: config.supabasePublishableKey,
    tenantId: config.tenantId || 'pma-consulting',
    getAccessToken: () => authClient.getAccessToken()
  }));
} else if (runtimeConfig.adminApi) {
  managerPage?.classList.add('is-auth-pending');
  configureEventProvider(new HttpEventProvider({ baseUrl: runtimeConfig.adminApi }));
}

const filterOptions = [
  { value: 'all', label: 'All' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'drafts', label: 'Drafts' },
  { value: 'published', label: 'Published' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'past', label: 'Past' },
  { value: 'archived', label: 'Archived' }
];

const sortOptions = [
  { value: 'soonest', label: 'Soonest first' },
  { value: 'latest', label: 'Latest first' },
  { value: 'title', label: 'Title A–Z' }
];

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function formatEventRange(event) {
  if (!event.start) {
    return 'No date';
  }

  const start = parseEventDate(event.start);
  const end = event.end ? parseEventDate(event.end) : start;
  const now = new Date();

  // Check if event is happening now
  const isHappeningNow = now >= start && now <= end;

  const formatDate = (date) =>
    new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    }).format(date);

  let dateText = '';

  if (event.allDay && event.end) {
    const startDay = new Date(start);
    const endDay = new Date(end);
    startDay.setHours(0, 0, 0, 0);
    endDay.setHours(0, 0, 0, 0);

    if (startDay.getTime() !== endDay.getTime()) {
      dateText = `${formatDate(startDay)} – ${formatDate(endDay)} · All day`;
    } else {
      dateText = `${formatDate(start)} · All day`;
    }
  } else if (event.allDay) {
    dateText = `${formatDate(start)} · All day`;
  } else {
    dateText = new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    }).format(start);
  }

  return {
    text: dateText,
    isHappeningNow
  };
}

function formatStatusLabel(status) {
  return status
    ? status.charAt(0).toUpperCase() + status.slice(1)
    : 'Draft';
}

function getStatusTone(status) {
  return `status status--${status || 'draft'}`;
}

async function getVisibleEvents() {
  const events = [...await getEvents()];

  const visible = filterAdminEvents(events, state.filter);

  visible.sort((a, b) => {
    const aDate = new Date(a.start || 0).getTime();
    const bDate = new Date(b.start || 0).getTime();

    if (state.sort === 'latest') {
      return bDate - aDate;
    }

    if (state.sort === 'title') {
      return String(a.title || '').localeCompare(String(b.title || ''));
    }

    return aDate - bDate;
  });

  return visible;
}

function renderStats(events) {
  const now = new Date();
  const upcoming = events.filter((event) => {
    const target = event.end ? parseEventDate(event.end) : parseEventDate(event.start || now);
    return target >= new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }).length;

  const published = events.filter((event) => event.status === 'published').length;
  const drafts = events.filter((event) => event.status === 'draft').length;

  const stats = [
    { label: 'Total Events', value: events.length },
    { label: 'Published', value: published },
    { label: 'Drafts', value: drafts },
    { label: 'Upcoming', value: upcoming }
  ];

  const container = document.querySelector('#stats-grid');
  if (!container) {
    return;
  }

  container.innerHTML = stats
    .map(
      (stat) => `
        <article class="stat-card">
          <span class="stat-label">${escapeHtml(stat.label)}</span>
          <strong class="stat-value">${escapeHtml(stat.value)}</strong>
        </article>
      `
    )
    .join('');
}

function renderProviderIndicator() {
  const header = document.querySelector('.page-header > div');
  if (!header || header.querySelector('.provider-indicator')) {
    return;
  }

  const indicator = document.createElement('small');
  indicator.className = 'provider-indicator';
  if (isSupabaseMode) {
    indicator.textContent = `Data: Supabase${authenticatedTenantName ? ` · Client: ${authenticatedTenantName}` : ''}`;
  } else {
    indicator.textContent = runtimeConfig.adminApi
      ? `Data: Remote Development API${authenticatedTenantName ? ` · Client: ${authenticatedTenantName}` : ''}`
      : 'Data: Local Development Storage';
  }
  header.appendChild(indicator);
}

async function renderEvents() {
  const container = document.querySelector('#event-table-body');
  if (!container) {
    return;
  }

  const events = await getVisibleEvents();

  if (events.length === 0) {
    container.innerHTML = `
      <tr>
        <td colspan="5" class="empty-state">
          No events match this view.
        </td>
      </tr>
    `;
    return;
  }

  container.innerHTML = events
    .map(
      (event) => {
        const dateInfo = formatEventRange(event);
        const dateText = typeof dateInfo === 'string' ? dateInfo : dateInfo.text;
        const happeningNow = typeof dateInfo === 'string' ? false : dateInfo.isHappeningNow;
        
        return `
        <tr data-id="${escapeHtml(event.id)}">
          <td>
            <div class="event-title-block">
              <strong>${escapeHtml(event.title)}</strong>
              <small>${escapeHtml(event.category || 'General')}</small>
            </div>
          </td>
          <td>
            ${escapeHtml(dateText)}
            ${happeningNow ? '<span class="event-happening-now">Happening Now</span>' : ''}
          </td>
          <td>
            <span class="${getStatusTone(event.status)}">${escapeHtml(formatStatusLabel(event.status))}</span>
          </td>
          <td>${escapeHtml(event.location?.name || '—')}</td>
          <td>
            <div class="row-actions">
              <button class="secondary-action" data-action="edit" data-id="${escapeHtml(event.id)}">Edit</button>
              ${event.status === 'published' ? `<button class="secondary-action" data-action="toggle" data-id="${escapeHtml(event.id)}">Unpublish</button>` : `<button class="secondary-action" data-action="toggle" data-id="${escapeHtml(event.id)}">Publish</button>`}
              <button class="danger-action" data-action="delete" data-id="${escapeHtml(event.id)}">Delete</button>
            </div>
          </td>
        </tr>
      `;
      }
    )
    .join('');
}

function renderFilters() {
  const container = document.querySelector('#filter-row');
  if (!container) {
    return;
  }

  container.innerHTML = filterOptions
    .map(
      (option) => `
        <button
          type="button"
          class="filter-button ${state.filter === option.value ? 'is-active' : ''}"
          data-filter="${escapeHtml(option.value)}"
        >
          ${escapeHtml(option.label)}
        </button>
      `
    )
    .join('');
}

function renderSort() {
  const select = document.querySelector('#sort-select');
  if (!select) {
    return;
  }

  select.innerHTML = sortOptions
    .map(
      (option) => `
        <option value="${escapeHtml(option.value)}" ${state.sort === option.value ? 'selected' : ''}>
          ${escapeHtml(option.label)}
        </option>
      `
    )
    .join('');
}

async function renderViewState() {
  const listView = document.querySelector('#event-list-view');
  const calendarView = document.querySelector('#admin-calendar');

  if (!listView || !calendarView) {
    return;
  }

  const isCalendar = state.view === 'calendar';
  listView.hidden = isCalendar;
  calendarView.hidden = !isCalendar;

  document.querySelectorAll('[data-view]').forEach((button) => {
    const isActive = button.dataset.view === state.view;
    button.classList.toggle('is-active', isActive);
    button.setAttribute('aria-selected', String(isActive));
  });

  if (isCalendar) {
    await adminCalendar?.render();
  }
}

function closePanel() {
  const panel = document.querySelector('#event-panel');
  if (!panel) {
    return;
  }

  const form = panel.querySelector('.event-form');
  if (form?.dataset.unsavedChanges === 'true') {
    const confirmed = window.confirm('You have unsaved changes. Are you sure you want to discard them?');
    if (!confirmed) {
      return false;
    }
  }

  panel.hidden = true;
  panel.innerHTML = '';
  return true;
}

function openPanel(event = null, initialStartDate = '') {
  const panel = document.querySelector('#event-panel');
  if (!panel) {
    return;
  }

  panel.hidden = false;

  const shell = document.createElement('div');
  shell.className = 'panel-shell';

  const heading = document.createElement('div');
  heading.className = 'panel-header';
  heading.innerHTML = `
    <div>
      <p class="eyebrow">Event Details</p>
      <h3>${event ? 'Edit Event' : 'Add Event'}</h3>
    </div>
    <button type="button" class="icon-button" data-action="close-panel" aria-label="Close panel">×</button>
  `;

  const form = createEventForm({
    event,
    initialStartDate,
    onSubmit: (payload) => handleFormSubmit(payload, event || null),
    onCancel: closePanel
  });

  const body = document.createElement('div');
  body.className = 'panel-body';
  body.appendChild(form);

  shell.appendChild(heading);
  shell.appendChild(body);

  panel.innerHTML = '';
  panel.appendChild(shell);

  const closeButton = panel.querySelector('[data-action="close-panel"]');
  if (closeButton) {
    closeButton.addEventListener('click', closePanel);
  }
}

async function attachToNewEvent(eventId, attachmentFile) {
  if (!attachmentUploadService) throw new Error('Attachment uploads are not configured.');
  const attachment = await attachmentUploadService.uploadAttachment({ eventId, file: attachmentFile });
  const attachmentResult = await updateEvent(eventId, { attachment });
  if (!attachmentResult.ok) {
    await attachmentUploadService.deleteAttachment(eventId, attachment.path);
    throw new Error(attachmentResult.errors?.join(', ') || 'Unable to save the event attachment.');
  }
}

async function handleFormSubmit(payload, eventToEdit = null) {
  if (!payload.title) {
    showToast('Event title is required', 'error');
    return;
  }

  // `eventToEdit` is the full event object (or null for a new event); the
  // repository is always addressed by its id.
  const eventId = eventToEdit?.id ?? null;

  try {
    const attachmentFile = payload.attachmentFile;
    const attachmentBefore = eventToEdit?.attachment || null;
    delete payload.attachmentFile;
    if (payload.attachmentRemoved) {
      payload.attachment = null;
    }
    delete payload.attachmentRemoved;

    if (eventId) {
    // Editing existing event
    const updateResult = await updateEvent(eventId, payload);

    if (updateResult.ok) {
      if (attachmentFile) {
        if (!attachmentUploadService) throw new Error('Attachment uploads are not configured.');
        const attachment = await attachmentUploadService.uploadAttachment({ eventId, file: attachmentFile });
        const attachmentResult = await updateEvent(eventId, { attachment });
        if (!attachmentResult.ok) {
          throw new Error(attachmentResult.errors?.join(', ') || 'Unable to save the event attachment.');
        }
        if (attachmentBefore?.path) await attachmentUploadService.deleteAttachment(eventId, attachmentBefore.path);
      }
      if (payload.attachment === null && attachmentBefore?.path && attachmentUploadService) {
        await attachmentUploadService.deleteAttachment(eventId, attachmentBefore.path);
      }
      showToast('Event updated successfully', 'success');
      closePanel();
      await renderAll();
    } else {
      const errorMsg = updateResult.errors?.join(', ') || 'Failed to update event';
      console.error('[M-Events] Event update rejected', updateResult.errors);
      showToast(errorMsg, 'error');
    }
    } else {
    // Creating new event
    const createResult = await createEvent(payload);

    if (createResult.ok) {
      if (attachmentFile) {
        // The event row already exists. If the attachment step fails we must
        // not leave the panel open in "new event" mode: saving again would
        // create a duplicate event. Close the panel and let the user retry
        // the attachment by editing the event that was created.
        try {
          await attachToNewEvent(createResult.event.id, attachmentFile);
        } catch (attachmentError) {
          console.error('[M-Events] Event created but attachment failed', attachmentError);
          showToast('Event saved, but the attachment failed. Open the event to try the attachment again.', 'error');
          closePanel();
          await renderAll();
          return;
        }
      }
      showToast('Event created successfully', 'success');
      closePanel();
      await renderAll();
    } else {
      const errorMsg = createResult.errors?.join(', ') || 'Failed to create event';
      console.error('[M-Events] Event create rejected', createResult.errors);
      showToast(errorMsg, 'error');
    }
    }
  } catch (error) {
    // Keep the user-facing message generic, but surface the real failure
    // (auth / validation / network / Supabase REST / attachment upload) so it
    // is diagnosable from the browser console.
    console.error('[M-Events] Unable to save the event', error);
    showToast('Unable to save the event.', 'error');
  }
}

async function handleTableAction(event) {
  const target = event.target.closest('[data-action]');
  if (!target) {
    return;
  }

  const action = target.dataset.action;
  const id = target.dataset.id;

  if (!id) {
    return;
  }

  if (target.disabled) {
    return;
  }

  const currentEvent = (await getEvents()).find((item) => item.id === id);
  if (!currentEvent) {
    return;
  }

  if (action === 'edit') {
    openPanel(currentEvent);
    return;
  }

  if (action === 'toggle') {
    const nextStatus = currentEvent.status === 'published' ? 'draft' : 'published';
    target.disabled = true;

    try {
      const updated = await updateEvent(id, {
        status: nextStatus,
        publishedAt: nextStatus === 'published' ? new Date().toISOString() : null
      });

      if (updated.ok) {
        const message = nextStatus === 'published'
          ? `Event "${currentEvent.title}" published`
          : `Event "${currentEvent.title}" unpublished`;
        showToast(message, 'success');
        await renderAll();
      } else {
        console.error('[M-Events] Failed to update event status', updated.errors);
        showToast(updated.errors?.join(', ') || 'Failed to update event status', 'error');
      }
    } finally {
      target.disabled = false;
    }
    return;
  }
  if (action === 'delete') {

    const confirmed = window.confirm(`Delete "${currentEvent.title}"?\n\nThis cannot be undone.`);
    if (!confirmed) {
      return;
    }

    target.disabled = true;
    try {
      const deleteResult = await deleteEvent(id);
      if (deleteResult) {
        showToast(`Event "${currentEvent.title}" deleted`, 'success');
        await renderAll();
      } else {
        showToast('Failed to delete event', 'error');
      }
    } finally {
      target.disabled = false;
    }
  }
}

async function renderAll() {
  try {
    const events = await getEvents();
    renderStats(events);
    renderProviderIndicator();
    renderFilters();
    renderSort();
    await renderEvents();
    await renderViewState();
  } catch (error) {
    console.error('[M-Events] Unable to load events', error);
    showToast('Unable to load events.', 'error');
  }
}

function bindEvents() {
  document.querySelector('#add-event')?.addEventListener('click', () => openPanel());

  logoutButton?.addEventListener('click', async () => {
    logoutButton.disabled = true;
    try {
      if (isSupabaseMode && authClient) {
        await authClient.logout();
        globalThis.location.replace('./login.html');
        return;
      }

      await new HttpAuthClient({ baseUrl: runtimeConfig.adminApi }).logout();
    } finally {
      if (!isSupabaseMode) {
        globalThis.location.replace(`./login.html?admin-api=${encodeURIComponent(runtimeConfig.adminApi)}`);
      }
    }
  });

  document.querySelector('.view-switcher')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-view]');
    if (!button) {
      return;
    }

    state.view = button.dataset.view;
    void renderViewState();
  });

  document.querySelector('#sort-select')?.addEventListener('change', (event) => {
    state.sort = event.target.value;
    void renderEvents();
  });

  document.querySelector('#filter-row')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-filter]');
    if (!button) {
      return;
    }

    state.filter = button.dataset.filter;
    void renderAll();
  });

  document.querySelector('#event-table-body')?.addEventListener('click', (event) => {
    void handleTableAction(event).catch((error) => {
      console.error('[M-Events] Unable to update the event', error);
      showToast('Unable to update the event.', 'error');
    });
  });

  document.querySelector('#event-panel')?.addEventListener('click', (event) => {
    if (event.target === event.currentTarget) {
      closePanel();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closePanel();
    }
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  if (isSupabaseMode) {
    try {
      const { payload } = await authClient.session();
      if (!payload?.authenticated) {
        globalThis.location.replace('./login.html?returnTo=/views/events.html');
        return;
      }

      authenticatedTenantName = payload.user?.email || '';
      if (logoutButton) logoutButton.hidden = false;
    } catch {
      globalThis.location.replace('./login.html?returnTo=/views/events.html');
      return;
    }

    managerPage?.classList.remove('is-auth-pending');
  } else if (runtimeConfig.adminApi) {
    try {
      const { payload } = await new HttpAuthClient({ baseUrl: runtimeConfig.adminApi }).session();
      if (!payload?.authenticated) {
        globalThis.location.replace(`./login.html?admin-api=${encodeURIComponent(runtimeConfig.adminApi)}&returnTo=/views/events.html`);
        return;
      }
      authenticatedTenantName = payload.tenant?.name || '';
      if (logoutButton) logoutButton.hidden = false;
    } catch {
      globalThis.location.replace(`./login.html?admin-api=${encodeURIComponent(runtimeConfig.adminApi)}&returnTo=/views/events.html`);
      return;
    }
    managerPage?.classList.remove('is-auth-pending');
  } else {
    managerPage?.classList.remove('is-auth-pending');
  }

  adminCalendar = createAdminCalendar({
    container: document.querySelector('#admin-calendar'),
    getEvents,
    getFilter: () => state.filter,
    onEventClick: async (id) => {
      const event = (await getEvents()).find((item) => item.id === id);
      if (event) {
        openPanel(event);
      }
    },
    onDateClick: (date) => openPanel(null, date)
  });
  bindEvents();
  void renderAll();
});
