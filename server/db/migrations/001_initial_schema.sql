CREATE TABLE IF NOT EXISTS m_events_migrations (
  id TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  start_value TEXT NOT NULL,
  end_value TEXT NOT NULL DEFAULT '',
  all_day BOOLEAN NOT NULL DEFAULT FALSE,
  location_name TEXT NOT NULL DEFAULT '',
  location_address TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  registration_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('draft', 'published', 'cancelled', 'archived')),
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  published_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS events_tenant_id_idx ON events (tenant_id);
CREATE INDEX IF NOT EXISTS events_tenant_status_idx ON events (tenant_id, status);
CREATE INDEX IF NOT EXISTS events_tenant_start_idx ON events (tenant_id, start_value);
