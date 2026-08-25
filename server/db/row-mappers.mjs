export function mapTenantRow(row) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at)
  };
}

export function mapEventRow(row) {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    title: row.title,
    description: row.description,
    start: row.start_value,
    end: row.end_value,
    allDay: row.all_day,
    location: {
      name: row.location_name,
      address: row.location_address
    },
    category: row.category,
    registrationUrl: row.registration_url,
    attachment: row.attachment || null,
    status: row.status,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
    publishedAt: toIsoString(row.published_at)
  };
}

function toIsoString(value) {
  return value instanceof Date ? value.toISOString() : value;
}
