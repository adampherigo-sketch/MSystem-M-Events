import { randomUUID } from 'node:crypto';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function validateTenantSlug(slug) {
  return typeof slug === 'string' && SLUG_PATTERN.test(slug);
}

export function normalizeTenant(input = {}) {
  const now = new Date().toISOString();
  return {
    id: String(input.id || `tenant_${randomUUID()}`),
    name: String(input.name || '').trim(),
    slug: String(input.slug || '').trim().toLowerCase(),
    createdAt: input.createdAt || now,
    updatedAt: now
  };
}

export function validateTenant(tenant) {
  const errors = [];
  if (!tenant.id) errors.push('Tenant ID is required.');
  if (!tenant.name) errors.push('Tenant name is required.');
  if (!validateTenantSlug(tenant.slug)) errors.push('Tenant slug must use lowercase letters, numbers, and hyphens.');
  return { valid: errors.length === 0, errors };
}
