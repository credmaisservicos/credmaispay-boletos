CREATE OR REPLACE FUNCTION public.mark_announcement_read(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if not exists (select 1 from public.store_announcements a where a.id = p_id and private.announcement_targets_store(a.audience, a.segment, a.store_id, v_store)) then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  insert into public.store_announcement_reads (announcement_id, user_id, store_id) values (p_id, (select auth.uid()), v_store)
  on conflict (announcement_id, user_id) do nothing;
end; $$;
