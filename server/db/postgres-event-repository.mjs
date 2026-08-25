import { NotFoundError, StorageError } from '../errors.mjs';
import { mapEventRow } from './row-mappers.mjs';

const EVENT_COLUMNS = `id, tenant_id, title, description, start_value, end_value,
  all_day, location_name, location_address, category, registration_url, attachment, status,
  created_at, updated_at, published_at`;

export class PostgresEventRepository {
  constructor({ client }) {
    this.client = client;
  }

  async getEvents(tenantId) {
    const result = await this.client.query(
      `SELECT ${EVENT_COLUMNS} FROM events WHERE tenant_id = $1 ORDER BY start_value`,
      [tenantId]
    );
    return result.rows.map(mapEventRow);
  }

  async getEvent(tenantId, eventId) {
    const result = await this.client.query(
      `SELECT ${EVENT_COLUMNS} FROM events WHERE tenant_id = $1 AND id = $2`,
      [tenantId, eventId]
    );
    if (!result.rows[0]) throw new NotFoundError();
    return mapEventRow(result.rows[0]);
  }

  async createEvent(tenantId, event) {
    try {
      const result = await this.client.query(
        `INSERT INTO events (${EVENT_COLUMNS.replaceAll(' ', '').replaceAll('\n', '')})
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
         RETURNING ${EVENT_COLUMNS}`,
        [event.id, tenantId, event.title, event.description, event.start, event.end,
          event.allDay, event.location.name, event.location.address, event.category,
          event.registrationUrl, event.attachment, event.status, event.createdAt, event.updatedAt, event.publishedAt]
      );
      return mapEventRow(result.rows[0]);
    } catch {
      throw new StorageError();
    }
  }

  async updateEvent(tenantId, eventId, event) {
    try {
      const result = await this.client.query(
        `UPDATE events SET title = $1, description = $2, start_value = $3,
         end_value = $4, all_day = $5, location_name = $6, location_address = $7,
         category = $8, registration_url = $9, attachment = $10, status = $11, updated_at = $12,
         published_at = $13 WHERE tenant_id = $14 AND id = $15 RETURNING ${EVENT_COLUMNS}`,
        [event.title, event.description, event.start, event.end, event.allDay,
          event.location.name, event.location.address, event.category,
          event.registrationUrl, event.attachment, event.status, event.updatedAt, event.publishedAt,
          tenantId, eventId]
      );
      if (!result.rows[0]) throw new NotFoundError();
      return mapEventRow(result.rows[0]);
    } catch (error) {
      if (error instanceof NotFoundError) throw error;
      throw new StorageError();
    }
  }

  async deleteEvent(tenantId, eventId) {
    try {
      const result = await this.client.query(
        'DELETE FROM events WHERE tenant_id = $1 AND id = $2',
        [tenantId, eventId]
      );
      if (result.rowCount !== 1) throw new NotFoundError();
      return true;
    } catch (error) {
      if (error instanceof NotFoundError) throw error;
      throw new StorageError();
    }
  }
}
