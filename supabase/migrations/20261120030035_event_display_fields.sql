-- Display fields first needed by the PMA Consulting site, useful for any tenant.
--
-- slug            stable public id chosen by the client site (e.g.
--                 "buddies-spa-halloween-2026"); unique per tenant when set.
--                 Client feeds use it to match / replace their own records.
-- role            short line describing the tenant's involvement
--                 ("Hosted by PMA Consulting LLC").
-- last_entry      display string for latest admission ("9:40 PM"); does not
--                 change the event's end.
-- details         JSON array of short strings (lineup, admission notes).
-- calendar_poster when true and the attachment is an image, client calendars
--                 may use the poster as the day-cell artwork.
--
-- All additive and nullable/defaulted: existing rows and clients are unaffected.

alter table public.events
  add column if not exists slug            text,
  add column if not exists role            text,
  add column if not exists last_entry      text,
  add column if not exists details         jsonb   not null default '[]'::jsonb,
  add column if not exists calendar_poster boolean not null default false;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'events_slug_format_check') then
    alter table public.events
      add constraint events_slug_format_check
      check (slug is null or slug ~ '^[a-z0-9][a-z0-9-]{0,119}$');
  end if;

  if not exists (select 1 from pg_constraint where conname = 'events_details_array_check') then
    alter table public.events
      add constraint events_details_array_check
      check (jsonb_typeof(details) = 'array');
  end if;
end;
$$;

create unique index if not exists events_tenant_slug_key
  on public.events (tenant_id, slug)
  where slug is not null;
