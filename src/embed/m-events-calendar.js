import {
  getPublicEventSource
} from '../public/public-events.js';
import { HttpPublicEventSource } from '../data/http-public-event-source.js';

const stylesheetUrl = new URL(
  './m-events-calendar.css',
  import.meta.url
).href;

function dateKey(value) {
  const date = parseEventDate(value);

  const year = date.getFullYear();

  const month = String(
    date.getMonth() + 1
  ).padStart(2, '0');

  const day = String(
    date.getDate()
  ).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function parseEventDate(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-').map(Number);
    return new Date(year, month - 1, day);
  }

  return new Date(value);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function safeAttachment(attachment) {
  if (!attachment || typeof attachment !== 'object') {
    return null;
  }

  const type = String(attachment.type || '').toLowerCase();
  const url = String(attachment.url || '');
  if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(type) || !/^https?:\/\/.+/.test(url)) {
    return null;
  }

  return {
    name: String(attachment.name || 'Event attachment').replace(/[\\/]/g, '_'),
    type,
    url
  };
}

function isMultiDay(event) {
  if (!event.start || !event.end) {
    return false;
  }

  const startDate = parseEventDate(event.start);
  const endDate = parseEventDate(event.end);

  startDate.setHours(0, 0, 0, 0);
  endDate.setHours(0, 0, 0, 0);

  return startDate.getTime() !== endDate.getTime();
}

function getDateAtMidnight(dateStr) {
  const date = parseEventDate(dateStr);
  date.setHours(0, 0, 0, 0);
  return date;
}

function getEventDateRange(event) {
  if (!event.start) {
    return [];
  }

  if (!event.end || !isMultiDay(event)) {
    const startDate = getDateAtMidnight(event.start);
    return [startDate];
  }

  const startDate = getDateAtMidnight(event.start);
  const endDate = getDateAtMidnight(event.end);

  const dates = [];
  const current = new Date(startDate);

  while (current.getTime() <= endDate.getTime()) {
    dates.push(new Date(current));
    current.setDate(current.getDate() + 1);
  }

  return dates;
}

function eventIntersectsMonth(event, year, month) {
  const dates = getEventDateRange(event);

  if (dates.length === 0) {
    return false;
  }

  for (const date of dates) {
    if (date.getFullYear() === year && date.getMonth() === month) {
      return true;
    }
  }

  return false;
}

function formatEventTime(event) {
  if (event.allDay) {
    return '';
  }

  if (!event.start) {
    return '';
  }

  const date = parseEventDate(event.start);

  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  }).format(date);
}

function sortEventsForDay(events) {
  return events.sort((a, b) => {
    const aMulti = isMultiDay(a);
    const bMulti = isMultiDay(b);

    if (aMulti !== bMulti) {
      return aMulti ? -1 : 1;
    }

    const aAllDay = a.allDay;
    const bAllDay = b.allDay;

    if (aAllDay !== bAllDay) {
      return aAllDay ? -1 : 1;
    }

    const aStart = a.start ? parseEventDate(a.start) : null;
    const bStart = b.start ? parseEventDate(b.start) : null;

    if (aStart && bStart) {
      if (aStart.getTime() !== bStart.getTime()) {
        return aStart.getTime() - bStart.getTime();
      }
    }

    return a.title.localeCompare(b.title);
  });
}

function getWeekStart(date, firstDay) {
  const dayOfWeek = date.getDay();
  const offset = (dayOfWeek - firstDay + 7) % 7;
  const weekStart = new Date(date);
  weekStart.setDate(weekStart.getDate() - offset);
  weekStart.setHours(0, 0, 0, 0);
  return weekStart;
}

function getWeekEnd(weekStart) {
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekEnd.getDate() + 6);
  weekEnd.setHours(23, 59, 59, 999);
  return weekEnd;
}

function buildCalendarWeeks(year, month, firstDay) {
  const firstOfMonth = new Date(year, month, 1);
  const lastOfMonth = new Date(year, month + 1, 0);

  const firstWeekStart = getWeekStart(firstOfMonth, firstDay);

  const weeks = [];
  let current = new Date(firstWeekStart);

  while (current.getMonth() <= month || (current.getMonth() === month + 1 && current.getDate() <= 7)) {
    const weekDays = [];

    for (let i = 0; i < 7; i += 1) {
      weekDays.push(new Date(current));
      current.setDate(current.getDate() + 1);
    }

    const hasMonthDay = weekDays.some(
      (d) => d.getFullYear() === year && d.getMonth() === month
    );

    if (hasMonthDay) {
      weeks.push(weekDays);
    }
  }

  return weeks;
}

function getEventWeekSegments(event, week) {
  const eventDates = getEventDateRange(event);

  if (eventDates.length === 0) {
    return null;
  }

  const weekStart = week[0];
  const weekEnd = new Date(week[6]);
  weekEnd.setHours(23, 59, 59, 999);

  const segmentStart = eventDates.find(
    (d) => d.getTime() >= weekStart.getTime() && d.getTime() <= weekEnd.getTime()
  );

  if (!segmentStart) {
    return null;
  }

  const eventDatesCopy = [...eventDates].reverse();
  const segmentEnd = eventDatesCopy.find(
    (d) => d.getTime() >= weekStart.getTime() && d.getTime() <= weekEnd.getTime()
  );

  if (!segmentEnd) {
    return null;
  }

  const startDayIndex = week.findIndex(
    (d) => d.getTime() === segmentStart.getTime()
  );

  const endDayIndex = week.findIndex(
    (d) => d.getTime() === segmentEnd.getTime()
  );

  const isStart = eventDates[0].getTime() === segmentStart.getTime();
  const isEnd = eventDates[eventDates.length - 1].getTime() === segmentEnd.getTime();

  return {
    event,
    startDayIndex,
    endDayIndex,
    isStart,
    isEnd,
    span: endDayIndex - startDayIndex + 1
  };
}

function sortMultiDayEvents(events) {
  return events.sort((a, b) => {
    const aStart = getDateAtMidnight(a.start);
    const bStart = getDateAtMidnight(b.start);

    if (aStart.getTime() !== bStart.getTime()) {
      return aStart.getTime() - bStart.getTime();
    }

    const aEnd = getDateAtMidnight(a.end || a.start);
    const bEnd = getDateAtMidnight(b.end || b.start);

    const aSpan = aEnd.getTime() - aStart.getTime();
    const bSpan = bEnd.getTime() - bStart.getTime();

    if (aSpan !== bSpan) {
      return bSpan - aSpan;
    }

    return a.title.localeCompare(b.title);
  });
}

function assignSegmentLanes(segments) {
  const lanes = new Map();

  for (const segment of segments) {
    let laneNum = 0;

    while (true) {
      if (!lanes.has(laneNum)) {
        lanes.set(laneNum, []);
      }

      const laneSegments = lanes.get(laneNum);
      let hasConflict = false;

      for (const existing of laneSegments) {
        const rangesOverlap =
          !(segment.endDayIndex < existing.startDayIndex) &&
          !(segment.startDayIndex > existing.endDayIndex);

        if (rangesOverlap) {
          hasConflict = true;
          break;
        }
      }

      if (!hasConflict) {
        laneSegments.push(segment);
        segment.lane = laneNum;
        break;
      }

      laneNum += 1;
    }
  }

  return Math.max(...Array.from(lanes.keys()), -1) + 1;
}

function getSegmentClasses(segment) {
  const classes = ['multi-day-segment'];

  if (segment.isStart) {
    classes.push('segment-start');
  }

  if (segment.isEnd) {
    classes.push('segment-end');
  }

  if (!segment.isStart && !segment.isEnd) {
    classes.push('segment-continue');
  }

  return classes.join(' ');
}

class MEventsCalendar extends HTMLElement {
  static get observedAttributes() {
    return ['theme'];
  }

  constructor() {
    super();

    this.attachShadow({
      mode: 'open'
    });

    const now = new Date();

    this.year = now.getFullYear();
    this.month = now.getMonth();
    this.events = [];
    this.loading = true;
    this.loadError = false;
  }

  connectedCallback() {
    void this.loadEvents();
  }

  attributeChangedCallback(name) {
    if (name === 'theme' && !this.loading && this.events) {
      this.render();
    }
  }

  get feedUrl() {
    return this.getAttribute('feed-url');
  }

  get publicSource() {
    return this.feedUrl
      ? new HttpPublicEventSource({ feedUrl: this.feedUrl })
      : getPublicEventSource();
  }

  async loadEvents() {
    this.loading = true;
    this.loadError = false;
    this.renderStatus('Loading events…');

    try {
      this.events = await this.publicSource.getPublicEvents();
      this.loading = false;
      this.render();
    } catch {
      this.loading = false;
      this.loadError = true;
      this.renderStatus('Unable to load events.');
    }
  }

  renderStatus(message) {
    this.shadowRoot.innerHTML = `
      <link rel="stylesheet" href="${stylesheetUrl}">
      <section class="calendar calendar--status" aria-live="polite">
        <p class="calendar-status">${escapeHtml(message)}</p>
      </section>
    `;
  }

  get firstDay() {
    return this.getAttribute('first-day') === 'monday'
      ? 1
      : 0;
  }

  get accent() {
    return this.getAttribute('accent') || '#5b55d6';
  }

  monthEvents() {
    return this.events
      .filter((event) =>
        eventIntersectsMonth(event, this.year, this.month)
      );
  }

  render() {
    const events = this.monthEvents();
    const accentStyle = this.hasAttribute('accent')
      ? `--m-events-primary:${escapeHtml(this.accent)};`
      : '';
    const allMultiDayEvents = events.filter((e) => isMultiDay(e));
    const sortedMultiDayEvents = sortMultiDayEvents(allMultiDayEvents);

    const weekdayNames =
      this.firstDay === 1
        ? [
            'Mon',
            'Tue',
            'Wed',
            'Thu',
            'Fri',
            'Sat',
            'Sun'
          ]
        : [
            'Sun',
            'Mon',
            'Tue',
            'Wed',
            'Thu',
            'Fri',
            'Sat'
          ];

    const weeks = buildCalendarWeeks(this.year, this.month, this.firstDay);

    const dayMap = new Map();

    for (let day = 1; day <= new Date(this.year, this.month + 1, 0).getDate(); day += 1) {
      const dayDate = new Date(this.year, this.month, day);
      dayDate.setHours(0, 0, 0, 0);

      const dayEvents = [];

      for (const event of events) {
        const dates = getEventDateRange(event);

        for (const date of dates) {
          if (date.getTime() === dayDate.getTime()) {
            dayEvents.push(event);
            break;
          }
        }
      }

      if (dayEvents.length > 0) {
        dayMap.set(day, sortEventsForDay(dayEvents));
      }
    }

    let weeksHtml = '';

    for (const week of weeks) {
      const weekSegments = [];

      for (const event of sortedMultiDayEvents) {
        const seg = getEventWeekSegments(event, week);

        if (seg) {
          weekSegments.push(seg);
        }
      }

      const laneCount = assignSegmentLanes(weekSegments);

      let multiDayLayerHtml = '';

      if (laneCount > 0) {
        const segmentsByLane = new Map();

        for (const seg of weekSegments) {
          if (!segmentsByLane.has(seg.lane)) {
            segmentsByLane.set(seg.lane, []);
          }

          segmentsByLane.get(seg.lane).push(seg);
        }

        for (let lane = 0; lane < laneCount; lane += 1) {
          const laneSegs = segmentsByLane.get(lane) || [];

          for (const seg of laneSegs) {
            const colStart = seg.startDayIndex + 1;
            const colEnd = seg.endDayIndex + 2;
            const classes = getSegmentClasses(seg);

            multiDayLayerHtml += `
              <div
                class="${classes}"
                data-event-id="${escapeHtml(seg.event.id)}"
                style="grid-column: ${colStart} / ${colEnd}; grid-row: ${lane + 1};"
              >
                <div class="segment-bar">
                  ${escapeHtml(seg.event.title)}
                </div>
              </div>
            `;
          }
        }
      }

      let dayCellsHtml = '';

      for (let i = 0; i < 7; i += 1) {
        const dayDate = week[i];
        const isCurrentMonth =
          dayDate.getFullYear() === this.year &&
          dayDate.getMonth() === this.month;

        const day = dayDate.getDate();
        const dayEvents = dayMap.get(day) || [];
        const today = new Date();
        const isToday = dayDate.getFullYear() === today.getFullYear()
          && dayDate.getMonth() === today.getMonth()
          && dayDate.getDate() === today.getDate();

        const singleDayEvents = dayEvents.filter((e) => !isMultiDay(e));

        let eventsHtml = '';

        for (const event of singleDayEvents) {
          const time = formatEventTime(event);
          const timePrefix = time ? `${time} ` : '';

          eventsHtml += `
            <button
              class="event"
              data-event-id="${escapeHtml(event.id)}"
            >
              ${timePrefix}${escapeHtml(event.title)}
            </button>
          `;
        }

        const dayClasses = [
          isCurrentMonth ? 'day' : 'day day--outside-month',
          isToday ? 'day--today' : ''
        ].filter(Boolean).join(' ');

        dayCellsHtml += `
          <div class="${dayClasses}">
            <span class="day-number">
              ${day}
            </span>

            <div class="day-events">
              ${eventsHtml}
            </div>
          </div>
        `;
      }

      const gridRows = laneCount > 0 ? `${laneCount + 1}` : '1';

      weeksHtml += `
        <div
          class="calendar-week"
          style="--multi-day-lane-count: ${laneCount};"
        >
          ${
            laneCount > 0
              ? `<div class="week-multi-day" style="grid-template-rows: repeat(${laneCount}, 1fr);">
                  ${multiDayLayerHtml}
                </div>`
              : ''
          }

          <div class="week-days">
            ${dayCellsHtml}
          </div>
        </div>
      `;
    }

    const monthLabel = new Intl.DateTimeFormat(undefined, {
      month: 'long',
      year: 'numeric'
    }).format(new Date(this.year, this.month, 1));

    this.shadowRoot.innerHTML = `
      <link
        rel="stylesheet"
        href="${stylesheetUrl}"
      >

      <section
        class="calendar"
        style="${accentStyle}"
      >
        ${events.length === 0 ? '<p class="calendar-status">No published events.</p>' : ''}
        <header class="calendar-header">

          <button
            class="nav"
            data-action="previous"
            aria-label="Previous month"
          >
            ‹
          </button>

          <h2>
            ${escapeHtml(monthLabel)}
          </h2>

          <button
            class="nav"
            data-action="next"
            aria-label="Next month"
          >
            ›
          </button>

        </header>

        <div class="weekdays">
          ${weekdayNames
            .map(
              (name) =>
                `<div>${name}</div>`
            )
            .join('')}
        </div>

        <div class="weeks-container">
          ${weeksHtml}
        </div>

        <div
          class="event-detail"
          hidden
        ></div>
      </section>
    `;

    this.shadowRoot
      .querySelector('[data-action="previous"]')
      .addEventListener('click', () => {
        this.month -= 1;

        if (this.month < 0) {
          this.month = 11;
          this.year -= 1;
        }

        this.render();
      });

    this.shadowRoot
      .querySelector('[data-action="next"]')
      .addEventListener('click', () => {
        this.month += 1;

        if (this.month > 11) {
          this.month = 0;
          this.year += 1;
        }

        this.render();
      });

    const allEventElements =
      this.shadowRoot.querySelectorAll('[data-event-id]');

    allEventElements.forEach((element) => {
      element.addEventListener(
        'click',
        (e) => {
          e.stopPropagation();
          this.showEvent(element.dataset.eventId);
        }
      );
    });
  }

  showEvent(id) {
    const event = this.events.find(
      (item) => item.id === id
    );

    const detail =
      this.shadowRoot.querySelector(
        '.event-detail'
      );

    if (!event || !detail) {
      return;
    }

    let dateText;

    if (isMultiDay(event)) {
      const startDate = new Intl.DateTimeFormat(
        undefined,
        {
          dateStyle: 'medium'
        }
      ).format(parseEventDate(event.start));

      const endDate = new Intl.DateTimeFormat(
        undefined,
        {
          dateStyle: 'medium'
        }
      ).format(parseEventDate(event.end));

      dateText = `${startDate} – ${endDate}`;
    } else {
      dateText = new Intl.DateTimeFormat(
        undefined,
        {
          dateStyle: 'medium',

          timeStyle:
            event.allDay
              ? undefined
              : 'short'
        }
      ).format(parseEventDate(event.start));
    }

    detail.hidden = false;

    const attachment = safeAttachment(event.attachment);
    const attachmentMarkup = attachment?.type.startsWith('image/')
      ? `
          <a class="event-attachment event-attachment--image" href="${escapeHtml(attachment.url)}" target="_blank" rel="noopener noreferrer">
            <img src="${escapeHtml(attachment.url)}" alt="${escapeHtml(attachment.name)}" loading="lazy" />
            <span>Open ${escapeHtml(attachment.name)}</span>
          </a>
        `
      : attachment?.type === 'application/pdf'
        ? `<a class="event-attachment-link" href="${escapeHtml(attachment.url)}" target="_blank" rel="noopener noreferrer">View Event Attachment</a>`
        : '';

    detail.innerHTML = `
      <button
        class="detail-close"
        aria-label="Close event details"
      >
        ×
      </button>

      <h3>
        ${escapeHtml(event.title)}
      </h3>

      <p class="detail-date">
        ${escapeHtml(dateText)}
      </p>

      ${
        event.location?.name
          ? `<p>${escapeHtml(event.location.name)}</p>`
          : ''
      }

      ${
        event.location?.address
          ? `<p>${escapeHtml(event.location.address)}</p>`
          : ''
      }

      ${
        event.description
          ? `<p>${escapeHtml(event.description)}</p>`
          : ''
      }

      ${attachmentMarkup}

      ${
        event.registrationUrl
          ? `
              <a
                href="${escapeHtml(event.registrationUrl)}"
                target="_blank"
                rel="noopener noreferrer"
              >
                More information
              </a>
            `
          : ''
      }
    `;

    detail
      .querySelector('.detail-close')
      .addEventListener('click', () => {
        detail.hidden = true;
        detail.innerHTML = '';
      });
  }
}

if (!customElements.get('m-events-calendar')) {
  customElements.define(
    'm-events-calendar',
    MEventsCalendar
  );
}
