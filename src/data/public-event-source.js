function toPublicEvent(event) {
  return {
    id: event.id,
    title: event.title,
    description: event.description,
    start: event.start,
    end: event.end,
    allDay: event.allDay,
    location: event.location,
    category: event.category,
    registrationUrl: event.registrationUrl
  };
}

export function projectPublicEvents(events, { allowStatusless = false } = {}) {
  return events
    .filter((event) => event.status === 'published' || (allowStatusless && !('status' in event)))
    .map(toPublicEvent)
    .sort((a, b) => new Date(a.start) - new Date(b.start));
}

export class LocalPublicEventSource {
  constructor({ eventRepository } = {}) {
    this.eventRepository = eventRepository;
  }

  async getPublicEvents() {
    return projectPublicEvents(await this.eventRepository.getEvents());
  }
}
