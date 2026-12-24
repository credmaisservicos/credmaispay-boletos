CREATE OR REPLACE FUNCTION public.mark_network_notice_read(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null or not exists (select 1 from public.network_notices n where n.id = p_id and n.archived_at is null and v_store = any(n.store_ids)) then
    raise exception 'notice not found' using errcode = 'P0002';
  end if;
  insert into public.network_notice_reads(notice_id, store_id, user_id) values (p_id, v_store, (select auth.uid()))
  on conflict do nothing;
end; $$;
