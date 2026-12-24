CREATE OR REPLACE FUNCTION public.set_pre_application_status(p_id uuid, p_status text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := (select private.current_store_id());
begin
  if not (select private.pre_application_visible(p_id)) or not ((select private.store_can('propostas_complementar')) or (p_status in ('opened', 'converted') and (select private.store_can('propostas_criar')))) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if p_status not in ('new', 'opened', 'converted', 'discarded') then raise exception 'invalid status' using errcode = '22023'; end if;
  if p_status = 'new' then
    update public.pre_applications
    set status = 'new', handled_by = (select auth.uid()), handled_at = now()
    where id = p_id and store_id = v_store and status = 'discarded';
    if not found then raise exception 'not found' using errcode = 'P0002'; end if;
    return;
  end if;
  update public.pre_applications
  set status = case when p_status = 'opened' and status <> 'new' then status else p_status end,
      handled_by = (select auth.uid()), handled_at = now()
  where id = p_id and store_id = v_store;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
end; $$;
