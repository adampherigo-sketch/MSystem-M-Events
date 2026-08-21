import { getEventProvider } from '../data/event-repository.js';
import {
  LocalPublicEventSource,
  projectPublicEvents
} from '../data/public-event-source.js';

let activeSource = new LocalPublicEventSource({
  eventRepository: {
    getEvents: () => getEventProvider().getEvents()
  }
});

export function configurePublicEventSource(source) {
  if (!source || typeof source.getPublicEvents !== 'function') {
    throw new TypeError('Public event source does not implement the required contract.');
  }

  activeSource = source;
  return activeSource;
}

export function getPublicEventSource() {
  return activeSource;
}

export async function getPublicEvents() {
  return projectPublicEvents(
    await activeSource.getPublicEvents(),
    { allowStatusless: true }
  );
}
