import { LocalEventProvider } from './local-event-provider.js';

let activeProvider = new LocalEventProvider();

function assertProvider(provider) {
  const methods = [
    'getEvents',
    'getEvent',
    'createEvent',
    'updateEvent',
    'deleteEvent'
  ];

  if (!provider || methods.some((method) => typeof provider[method] !== 'function')) {
    throw new TypeError('Event provider does not implement the required contract.');
  }
}

export function configureEventProvider(provider) {
  assertProvider(provider);
  activeProvider = provider;
  return activeProvider;
}

export function getEventProvider() {
  return activeProvider;
}

export async function getEvents() {
  return activeProvider.getEvents();
}

export async function getEvent(id) {
  return activeProvider.getEvent(id);
}

export async function createEvent(input) {
  return activeProvider.createEvent(input);
}

export async function updateEvent(id, patch) {
  return activeProvider.updateEvent(id, patch);
}

export async function deleteEvent(id) {
  return activeProvider.deleteEvent(id);
}
