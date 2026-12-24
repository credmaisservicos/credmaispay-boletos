CREATE OR REPLACE FUNCTION public.manage_own_notifications(p_ids uuid[], p_action text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_count integer; v_expected integer;
begin
  if not ((select private.is_operator()) or (select private.current_store_id()) is not null) then raise exception 'access denied' using errcode='42501'; end if;
  if p_action is null or p_action not in ('read','unread','archive','restore') or coalesce(cardinality(p_ids),0) not between 1 and 200 then raise exception 'invalid selection' using errcode='22023'; end if;
  select count(distinct x) into v_expected from unnest(p_ids) x;
  perform id from public.user_notifications where id=any(p_ids) and user_id=(select auth.uid()) for update;
  if (select count(*) from public.user_notifications where id=any(p_ids) and user_id=(select auth.uid()))<>v_expected then raise exception 'notification not found' using errcode='42501'; end if;
  update public.user_notifications set
    read_at=case when p_action='read' then now() when p_action='unread' then null else read_at end,
    archived_at=case when p_action='archive' then now() when p_action='restore' then null else archived_at end
  where id=any(p_ids) and user_id=(select auth.uid());
  get diagnostics v_count=row_count;
  return v_count;
end $$;
