-- Security advisor fixes for the live project (msystem-m-events).
--
-- rls_auto_enable() is Supabase's ensure_rls event-trigger function. Event
-- triggers do not check EXECUTE, so revoking it from API roles is safe and
-- stops it being callable over PostgREST.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

-- set_events_updated_at() only sets new.updated_at = now(); pin an empty
-- search_path so it cannot be hijacked via a mutable search path.
alter function public.set_events_updated_at() set search_path = '';
