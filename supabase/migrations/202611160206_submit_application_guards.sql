-- Migration 195 replaced the guarded RPC. Keep its current implementation private and restore the authorization wrapper.
drop function private.submit_application(uuid, jsonb);
alter function public.submit_application(uuid, jsonb) set schema private;
alter function private.submit_application(uuid, jsonb) rename to submit_application_impl;
revoke all on function private.submit_application_impl(uuid, jsonb) from public, anon, authenticated;

create function public.submit_application(p_application_id uuid, p_documents jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not coalesce((select private.is_operator()), false) and not coalesce((select private.store_can('vender')), false) then
    raise exception 'store access required' using errcode = '42501';
  end if;
  if not (select private.unit_application_open((select private.current_store_id())::text, p_application_id::text))
    and not (select private.can_see_application(p_application_id)) then
    raise exception 'application not editable' using errcode = '42501';
  end if;
  perform private.submit_application_impl(p_application_id, p_documents);
end;
$$;

revoke all on function public.submit_application(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.submit_application(uuid, jsonb) to authenticated;
notify pgrst, 'reload schema';
