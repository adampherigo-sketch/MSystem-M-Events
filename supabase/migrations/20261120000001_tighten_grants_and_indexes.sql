-- NOT YET APPLIED to the live project. Review, then apply.
--
-- 1. Grants: anon and authenticated hold TRUNCATE (and REFERENCES/TRIGGER) on
--    public.events. TRUNCATE is not subject to RLS. PostgREST does not expose it,
--    so it is not reachable through the API today, but nothing needs it.
revoke truncate, references, trigger on table public.events from anon, authenticated;

-- 2. Indexes for the queries M-Events and client sites actually run:
--    admin list:   tenant_id = ? order by start_at
--    public feed:  tenant_id = ? and status = 'published' order by start_at
create index if not exists events_tenant_start_idx
  on public.events (tenant_id, start_at);
create index if not exists events_tenant_status_start_idx
  on public.events (tenant_id, status, start_at);
