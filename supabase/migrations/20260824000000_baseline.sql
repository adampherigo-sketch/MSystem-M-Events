-- Baseline of the live Supabase project msystem-m-events (mgjzmtnwpcjvidagrime)
-- as it existed before the 2026-11-19 security hardening.
--
-- Reconstructed on 2026-11-19 from the live catalog (columns, constraints,
-- policies, triggers, functions, grants, storage bucket). The live project was
-- built by hand in the dashboard and had no migration history.
--
-- DO NOT run this against the live project: it already has this schema.
-- Mark it as applied there instead:
--   supabase migration repair --status applied 20260824000000
-- It exists so a fresh/branch/local database can be rebuilt to match live.
--
-- Time contract: start_at / end_at hold floating wall-clock times encoded with
-- a UTC offset (see src/data/civil-time.js). They are not true instants.

-- ---------------------------------------------------------------------------
-- events
-- ---------------------------------------------------------------------------
create table if not exists public.events (
  id               uuid        not null default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  tenant_id        text        not null default 'pma-consulting',
  title            text        not null,
  description      text,
  start_at         timestamptz not null,
  end_at           timestamptz,
  all_day          boolean     not null default false,
  location_name    text,
  location_address text,
  category         text,
  registration_url text,
  status           text        not null default 'draft',
  updated_at       timestamptz not null default now(),
  published_at     timestamptz,
  attachment       jsonb,
  constraint events_pkey primary key (id),
  constraint events_status_check
    check (status = any (array['draft', 'published', 'cancelled', 'archived']))
);

-- ---------------------------------------------------------------------------
-- updated_at trigger (search_path is pinned in 20261119000001)
-- ---------------------------------------------------------------------------
create or replace function public.set_events_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists events_set_updated_at on public.events;
create trigger events_set_updated_at
  before update on public.events
  for each row execute function public.set_events_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security (single hard-coded tenant; replaced by M-Core tenancy later)
-- ---------------------------------------------------------------------------
alter table public.events enable row level security;

drop policy if exists "Public can view published events" on public.events;
create policy "Public can view published events"
  on public.events for select to anon
  using (status = 'published');

drop policy if exists "Authenticated users can read PMA events" on public.events;
create policy "Authenticated users can read PMA events"
  on public.events for select to authenticated
  using (tenant_id = 'pma-consulting');

drop policy if exists "Authenticated users can create PMA events" on public.events;
create policy "Authenticated users can create PMA events"
  on public.events for insert to authenticated
  with check (tenant_id = 'pma-consulting');

drop policy if exists "Authenticated users can update PMA events" on public.events;
create policy "Authenticated users can update PMA events"
  on public.events for update to authenticated
  using (tenant_id = 'pma-consulting')
  with check (tenant_id = 'pma-consulting');

drop policy if exists "Authenticated users can delete PMA events" on public.events;
create policy "Authenticated users can delete PMA events"
  on public.events for delete to authenticated
  using (tenant_id = 'pma-consulting');

-- ---------------------------------------------------------------------------
-- Table privileges, matching live exactly (including the odd leftovers that
-- 20261120000001 tightens: anon/authenticated TRUNCATE, no service_role DML).
-- ---------------------------------------------------------------------------
revoke all on table public.events from anon, authenticated, service_role;
grant select, truncate, references, trigger on table public.events to anon;
grant select, insert, update, delete, truncate, references, trigger on table public.events to authenticated;
grant truncate, references, trigger on table public.events to service_role;

-- ---------------------------------------------------------------------------
-- Storage bucket for event attachments (public read; no storage.objects
-- policies — uploads go through the server with the service-role key)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'event-attachments',
  'event-attachments',
  true,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Supabase "auto-enable RLS" event trigger (created by the dashboard option).
-- Included so rebuilt databases behave like live. EXECUTE is revoked in
-- 20261119000001.
-- ---------------------------------------------------------------------------
create or replace function public.rls_auto_enable()
returns event_trigger
language plpgsql
security definer
set search_path to 'pg_catalog'
as $$
declare
  cmd record;
begin
  for cmd in
    select *
    from pg_event_trigger_ddl_commands()
    where command_tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      and object_type in ('table', 'partitioned table')
  loop
    if cmd.schema_name is not null
       and cmd.schema_name in ('public')
       and cmd.schema_name not in ('pg_catalog', 'information_schema')
       and cmd.schema_name not like 'pg_toast%'
       and cmd.schema_name not like 'pg_temp%' then
      begin
        execute format('alter table if exists %s enable row level security', cmd.object_identity);
        raise log 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      exception
        when others then
          raise log 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      end;
    else
      raise log 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)',
        cmd.object_identity, cmd.schema_name;
    end if;
  end loop;
end;
$$;

do $$
begin
  if not exists (select 1 from pg_event_trigger where evtname = 'ensure_rls') then
    create event trigger ensure_rls
      on ddl_command_end
      when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      execute function public.rls_auto_enable();
  end if;
end;
$$;
