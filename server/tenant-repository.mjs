import { NotFoundError } from './errors.mjs';

export class TenantRepository {
  constructor({ store }) {
    this.store = store;
  }

  async getTenant(id) {
    const tenant = (await this.store.read()).tenants.find((item) => item.id === id);
    if (!tenant) throw new NotFoundError('Tenant not found.');
    return tenant;
  }

  async getTenantBySlug(slug) {
    const tenant = (await this.store.read()).tenants.find((item) => item.slug === slug);
    if (!tenant) throw new NotFoundError('Tenant not found.');
    return tenant;
  }
}
