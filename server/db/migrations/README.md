# Legacy / development-only migrations

These files (`001_initial_schema.sql`, `002_event_attachments.sql`) define the
schema for the **local PostgreSQL development driver** (`M_EVENTS_STORAGE_DRIVER=postgres`):
text IDs, `start_value` / `end_value`, a `tenants` table and `m_events_migrations`.

They do **not** describe the live Supabase project, and must never be run
against it (`npm run db:migrate` with a live `M_EVENTS_DATABASE_URL`).

The live schema is tracked in `supabase/migrations/`, starting with
`20260824000000_baseline.sql`.
