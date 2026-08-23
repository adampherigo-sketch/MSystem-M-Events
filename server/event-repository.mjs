import { NotFoundError, StorageError } from './errors.mjs';

export class ServerEventRepository {
  constructor({ store }) {
    this.store = store;
  }

  async getEvents(tenantId = '') {
    const events = (await this.store.read()).events;
    return tenantId ? events.filter((event) => event.tenantId === tenantId) : events;
  }

  async getEvent(tenantId, id = tenantId) {
    if (arguments.length === 1) tenantId = '';
    const event = (await this.store.read()).events.find((item) => item.id === id && (!tenantId || item.tenantId === tenantId));
    if (!event) {
      throw new NotFoundError();
    }
    return event;
  }

  async createEvent(tenantId, event = tenantId) {
    try {
      await this.store.update((data) => ({
        ...data,
        events: [...data.events, event]
      }));
      return event;
    } catch (error) {
      throw error instanceof StorageError ? error : new StorageError();
    }
  }

  async updateEvent(tenantId, id, event) {
    if (arguments.length === 2) {
      event = id;
      id = tenantId;
      tenantId = '';
    }
    try {
      let found = false;
      await this.store.update((data) => ({
        ...data,
        events: data.events.map((item) => {
          if (item.id !== id || (tenantId && item.tenantId !== tenantId)) return item;
          found = true;
          return event;
        })
      }));
      if (!found) throw new NotFoundError();
      return event;
    } catch (error) {
      if (error instanceof NotFoundError) throw error;
      throw error instanceof StorageError ? error : new StorageError();
    }
  }

  async deleteEvent(tenantId, id = tenantId) {
    if (arguments.length === 1) tenantId = '';
    try {
      const data = await this.store.read();
      if (!data.events.some((event) => event.id === id && (!tenantId || event.tenantId === tenantId))) {
        throw new NotFoundError();
      }

      let found = false;
      await this.store.update((data) => ({
        ...data,
        events: data.events.filter((item) => {
          if (item.id === id && (!tenantId || item.tenantId === tenantId)) {
            found = true;
            return false;
          }
          return true;
        })
      }));
      if (!found) throw new NotFoundError();
      return true;
    } catch (error) {
      if (error instanceof NotFoundError) throw error;
      throw error instanceof StorageError ? error : new StorageError();
    }
  }
}
