CREATE OR REPLACE FUNCTION public.set_store_unblock(p_store_id uuid, p_until date, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not exists (select 1 from public.stores where id = p_store_id) then raise exception 'store not found' using errcode = '22023'; end if;
  if p_until is not null and (p_until < v_today or p_until > v_today + 30) then raise exception 'invalid date' using errcode = '22023'; end if;
  if p_until is not null and length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'reason required' using errcode = '22023'; end if;
  insert into public.store_controls (store_id, unblocked_until, unblock_reason, updated_by)
  values (p_store_id, p_until, nullif(trim(coalesce(p_reason, '')), ''), (select auth.uid()))
  on conflict (store_id) do update set unblocked_until = excluded.unblocked_until, unblock_reason = excluded.unblock_reason, updated_by = excluded.updated_by, updated_at = now();
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), case when p_until is null then 'store.unblock_ended' else 'store.unblocked' end, jsonb_build_object('until', p_until, 'reason', nullif(trim(coalesce(p_reason, '')), '')));
end; $$;
