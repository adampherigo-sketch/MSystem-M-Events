import { getEventProvider } from '../data/event-repository.js';
import {
  LocalPublicEventSource,
  projectPublicEvents
} from '../data/public-event-source.js';
import { SupabasePublicEventSource } from '../data/supabase-public-event-source.js';

const runtimeConfig = globalThis.M_EVENTS_CONFIG || {};

const defaultSource =
  runtimeConfig.supabaseUrl && runtimeConfig.supabasePublishableKey
    ? new SupabasePublicEventSource({
        url: runtimeConfig.supabaseUrl,
        publishableKey: runtimeConfig.supabasePublishableKey,
        tenantId: runtimeConfig.tenantId || 'pma-consulting'
      })
    : new LocalPublicEventSource({
        eventRepository: {
          getEvents: () => getEventProvider().getEvents()
        }
      });

let activeSource = defaultSource;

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
