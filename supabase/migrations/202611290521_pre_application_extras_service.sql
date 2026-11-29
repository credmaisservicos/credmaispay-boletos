-- The public form route (service role, already scoped by the store slug) records where the customer came from and the
-- preferred visit day. The previous version also required a store user's visibility and permission, which a server
-- call never has, so both fields were never saved.
create or replace function public.set_pre_application_extras(p_id uuid, p_source text, p_visit text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.pre_applications
  set source = nullif(substring(lower(coalesce(p_source, '')) from '^[a-z0-9_-]{0,40}'), ''),
      preferred_visit = nullif(left(trim(coalesce(p_visit, '')), 60), '')
  where id = p_id;
end $$;
revoke all on function public.set_pre_application_extras(uuid, text, text) from public, anon, authenticated;
grant execute on function public.set_pre_application_extras(uuid, text, text) to service_role;

notify pgrst, 'reload schema';
