CREATE OR REPLACE FUNCTION public.archive_network_notice(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  update public.network_notices set archived_at = now()
  where id = p_id and archived_at is null and root_store_id = (select private.network_root_id())
    and exists (select 1 from private.network_units());
  if not found then raise exception 'notice not found' using errcode = 'P0002'; end if;
  insert into public.audit_events(store_id, actor_id, event_type, details)
  values ((select private.network_root_id()), (select auth.uid()), 'network.notice_archived', jsonb_build_object('notice_id', p_id));
end; $$;
