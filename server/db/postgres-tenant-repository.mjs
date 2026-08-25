import { NotFoundError, StorageError } from '../errors.mjs';
import { mapTenantRow } from './row-mappers.mjs';

export class PostgresTenantRepository {
  constructor({ client }) {
    this.client = client;
  }

  async getTenant(id) {
    const result = await this.client.query(
      'SELECT id, name, slug, created_at, updated_at FROM tenants WHERE id = $1',
      [id]
    );
    if (!result.rows[0]) throw new NotFoundError('Tenant not found.');
    return mapTenantRow(result.rows[0]);
  }

  async getTenantBySlug(slug) {
    const result = await this.client.query(
      'SELECT id, name, slug, created_at, updated_at FROM tenants WHERE slug = $1',
      [slug]
    );
    if (!result.rows[0]) throw new NotFoundError('Tenant not found.');
    return mapTenantRow(result.rows[0]);
  }
}
