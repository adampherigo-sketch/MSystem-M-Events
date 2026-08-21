const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MAX_SINGLE_EVENTS = 3;

export function parseEventDate(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-').map(Number);
    return new Date(year, month - 1, day);
  }

  return new Date(value);
}

export function formatDateKey(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')
  ].join('-');
}

function startOfDay(date) {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  return result;
}

function getEventDateRange(event) {
  if (!event.start) {
    return [];
  }

  const start = startOfDay(parseEventDate(event.start));
  const end = startOfDay(parseEventDate(event.end || event.start));
  const dates = [];

  for (const current = new Date(start); current <= end; current.setDate(current.getDate() + 1)) {
    dates.push(new Date(current));
  }

  return dates;
}

function isMultiDay(event) {
  const dates = getEventDateRange(event);
  return dates.length > 1;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function statusLabel(status) {
  return status ? status.charAt(0).toUpperCase() + status.slice(1) : 'Draft';
}

function formatTime(event) {
  if (event.allDay || !event.start) {
    return '';
  }

  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit'
  }).format(parseEventDate(event.start));
}

function eventSort(a, b) {
  const aMulti = isMultiDay(a);
  const bMulti = isMultiDay(b);

  if (aMulti !== bMulti) {
    return aMulti ? -1 : 1;
  }

  if (Boolean(a.allDay) !== Boolean(b.allDay)) {
    return a.allDay ? -1 : 1;
  }

  const startDifference = parseEventDate(a.start || 0) - parseEventDate(b.start || 0);
  if (startDifference !== 0) {
    return startDifference;
  }

  return String(a.title || '').localeCompare(String(b.title || ''));
}

function getMonthWeeks(year, month) {
  const first = new Date(year, month, 1);
  const firstDay = new Date(year, month, 1 - first.getDay());
  const last = new Date(year, month + 1, 0);
  const lastDay = new Date(year, month, last.getDate() + (6 - last.getDay()));
  const weeks = [];

  for (const current = new Date(firstDay); current <= lastDay; current.setDate(current.getDate() + 7)) {
    const week = [];
    for (let index = 0; index < 7; index += 1) {
      const date = new Date(current);
      date.setDate(current.getDate() + index);
      date.setHours(0, 0, 0, 0);
      week.push(date);
    }
    weeks.push(week);
  }

  return weeks;
}

function getWeekSegments(events, week) {
  const weekStart = week[0].getTime();
  const weekEnd = week[6].getTime();
  const segments = [];

  events.filter(isMultiDay).forEach((event) => {
    const dates = getEventDateRange(event);
    const visibleDates = dates.filter((date) => date >= weekStart && date <= weekEnd);

    if (visibleDates.length === 0) {
      return;
    }

    const firstIndex = week.findIndex((date) => date.getTime() === visibleDates[0].getTime());
    const lastIndex = week.findIndex((date) => date.getTime() === visibleDates[visibleDates.length - 1].getTime());

    segments.push({
      event,
      startIndex: firstIndex,
      endIndex: lastIndex,
      startsEvent: dates[0].getTime() === visibleDates[0].getTime(),
      endsEvent: dates.at(-1).getTime() === visibleDates.at(-1).getTime()
    });
  });

  segments.sort((a, b) => eventSort(a.event, b.event));
  const lanes = [];

  segments.forEach((segment) => {
    let lane = 0;
    while (lanes[lane]?.some((existing) => !(segment.endIndex < existing.startIndex || segment.startIndex > existing.endIndex))) {
      lane += 1;
    }
    lanes[lane] ||= [];
    lanes[lane].push(segment);
    segment.lane = lane;
  });

  return segments;
}

function renderEventButton(event, onEventClick, continuation = false) {
  const time = formatTime(event);
  const status = statusLabel(event.status);
  const label = `${status}: ${time ? `${time} ` : ''}${event.title}`;
  const classes = [
    'admin-calendar-event',
    `admin-calendar-event--${event.status || 'draft'}`,
    continuation ? 'is-continuation' : ''
  ].filter(Boolean).join(' ');

  const button = document.createElement('button');
  button.type = 'button';
  button.className = classes;
  button.dataset.eventId = event.id;
  button.title = label;
  button.setAttribute('aria-label', label);
  button.innerHTML = `<span class="admin-calendar-event__status">${escapeHtml(status)}</span><span>${escapeHtml(time ? `${time} ` : '')}${escapeHtml(event.title)}</span>`;
  return button;
}

export function filterAdminEvents(events, filter) {
  const today = startOfDay(new Date());

  return events.filter((event) => {
    if (filter === 'drafts') return event.status === 'draft';
    if (filter === 'published') return event.status === 'published';
    if (filter === 'cancelled') return event.status === 'cancelled';
    if (filter === 'archived') return event.status === 'archived';

    const target = startOfDay(parseEventDate(event.end || event.start));
    if (filter === 'upcoming') return target >= today;
    if (filter === 'past') return target < today;
    return true;
  });
}

export function createAdminCalendar({
  container,
  getEvents,
  getFilter,
  onEventClick,
  onDateClick
}) {
  const state = {
    month: new Date().getMonth(),
    year: new Date().getFullYear()
  };

  async function render() {
    const events = filterAdminEvents(await getEvents(), getFilter()).sort(eventSort);
    const weeks = getMonthWeeks(state.year, state.month);
    const todayKey = formatDateKey(new Date());

    container.innerHTML = `
      <div class="admin-calendar-toolbar">
        <div class="admin-calendar-heading">
          <button type="button" class="secondary-action" data-calendar-action="previous" aria-label="Previous month">Previous</button>
          <h2>${new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(state.year, state.month, 1))}</h2>
          <button type="button" class="secondary-action" data-calendar-action="next" aria-label="Next month">Next</button>
        </div>
        <button type="button" class="secondary-action" data-calendar-action="today">Today</button>
      </div>
      <div class="admin-calendar-grid" role="grid" aria-label="Administrative event calendar">
        <div class="admin-calendar-weekdays" role="row">
          ${WEEKDAY_NAMES.map((name) => `<div role="columnheader">${name}</div>`).join('')}
        </div>
        <div class="admin-calendar-weeks">
          ${weeks.map((week) => renderWeek(week, events, todayKey)).join('')}
        </div>
      </div>
    `;

    bindControls();
  }

  function renderWeek(week, events, todayKey) {
    const segments = getWeekSegments(events, week);
    const multiDayIds = new Set(events.filter(isMultiDay).map((event) => event.id));
    const weekStart = week[0].getTime();
    const weekEnd = week[6].getTime();
    const dayEvents = week.map((date) => events.filter((event) => {
      if (multiDayIds.has(event.id)) return false;
      return getEventDateRange(event).some((eventDate) => eventDate.getTime() === date.getTime());
    }).sort(eventSort));

    const weekElement = document.createElement('div');
    weekElement.className = 'admin-calendar-week';
    weekElement.innerHTML = '<div class="admin-calendar-days"></div><div class="admin-calendar-spans"></div>';
    const daysElement = weekElement.querySelector('.admin-calendar-days');
    const spansElement = weekElement.querySelector('.admin-calendar-spans');

    week.forEach((date, index) => {
      const key = formatDateKey(date);
      const cell = document.createElement('div');
      cell.className = [
        'admin-calendar-day',
        date.getMonth() === state.month ? '' : 'is-outside-month',
        key === todayKey ? 'is-today' : ''
      ].filter(Boolean).join(' ');
      cell.setAttribute('role', 'gridcell');
      cell.innerHTML = `<button type="button" class="admin-calendar-date" data-date="${key}" aria-label="Add event on ${key}">${date.getDate()}</button><div class="admin-calendar-day-events"></div>`;

      const eventContainer = cell.querySelector('.admin-calendar-day-events');
      const visibleEvents = dayEvents[index];
      visibleEvents.slice(0, MAX_SINGLE_EVENTS).forEach((event) => eventContainer.appendChild(renderEventButton(event, onEventClick)));

      if (visibleEvents.length > MAX_SINGLE_EVENTS) {
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'admin-calendar-more';
        more.textContent = `+${visibleEvents.length - MAX_SINGLE_EVENTS} more`;
        more.dataset.date = key;
        more.setAttribute('aria-label', `Show ${visibleEvents.length - MAX_SINGLE_EVENTS} more events on ${key}`);
        eventContainer.appendChild(more);
      }

      daysElement.appendChild(cell);
    });

    segments.forEach((segment) => {
      const event = renderEventButton(segment.event, onEventClick, !segment.startsEvent);
      event.classList.add('admin-calendar-span');
      event.style.gridColumn = `${segment.startIndex + 1} / span ${segment.endIndex - segment.startIndex + 1}`;
      event.style.gridRow = String(segment.lane + 1);
      event.dataset.continuesBefore = String(!segment.startsEvent);
      event.dataset.continuesAfter = String(!segment.endsEvent);
      spansElement.appendChild(event);
    });

    return weekElement.outerHTML;
  }

  function bindControls() {
    container.querySelectorAll('.admin-calendar-event').forEach((button) => {
      button.addEventListener('click', () => onEventClick(button.dataset.eventId));
    });

    container.querySelectorAll('.admin-calendar-date').forEach((button) => {
      button.addEventListener('click', () => onDateClick(button.dataset.date));
    });

    container.querySelectorAll('.admin-calendar-more').forEach((button) => {
      button.addEventListener('click', async () => {
        const events = filterAdminEvents(await getEvents(), getFilter())
          .filter((event) => !isMultiDay(event) && getEventDateRange(event).some((date) => formatDateKey(date) === button.dataset.date))
          .sort(eventSort);
        const dayEvents = button.closest('.admin-calendar-day')?.querySelector('.admin-calendar-day-events');
        events.slice(MAX_SINGLE_EVENTS).forEach((event) => {
          const eventButton = renderEventButton(event, onEventClick);
          eventButton.addEventListener('click', () => onEventClick(event.id));
          dayEvents?.appendChild(eventButton);
        });
        button.remove();
      });
    });

    container.querySelector('[data-calendar-action="previous"]')?.addEventListener('click', () => {
      state.month -= 1;
      if (state.month < 0) {
        state.month = 11;
        state.year -= 1;
      }
      render();
    });

    container.querySelector('[data-calendar-action="next"]')?.addEventListener('click', () => {
      state.month += 1;
      if (state.month > 11) {
        state.month = 0;
        state.year += 1;
      }
      render();
    });

    container.querySelector('[data-calendar-action="today"]')?.addEventListener('click', () => {
      const today = new Date();
      state.month = today.getMonth();
      state.year = today.getFullYear();
      render();
    });

    container.querySelectorAll('.admin-calendar-date').forEach((button) => {
      button.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onDateClick(button.dataset.date);
        }
      });
    });
  }

  return { render };
}
