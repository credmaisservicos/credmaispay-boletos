CREATE OR REPLACE FUNCTION public.set_referral_status(p_id uuid, p_status text, p_note text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.referrals;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance access required' using errcode = '42501'; end if;
  if p_status not in ('recompensada', 'cancelada') or length(coalesce(p_note, '')) > 300 then raise exception 'invalid status' using errcode = '22023'; end if;
  select * into v_row from public.referrals where id = p_id for update;
  if not found then raise exception 'referral not found' using errcode = 'P0002'; end if;
  if (p_status = 'recompensada' and v_row.status <> 'qualificada') or (p_status = 'cancelada' and v_row.status = 'cancelada') then
    raise exception 'invalid transition' using errcode = '22023';
  end if;
  update public.referrals set status = p_status, note = coalesce(nullif(trim(p_note), ''), note),
    rewarded_at = case when p_status = 'recompensada' then now() else rewarded_at end,
    rewarded_by = case when p_status = 'recompensada' then (select auth.uid()) else rewarded_by end,
    cancelled_at = case when p_status = 'cancelada' then now() else cancelled_at end,
    cancelled_by = case when p_status = 'cancelada' then (select auth.uid()) else cancelled_by end
  where id = p_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_row.store_id, (select auth.uid()), case when p_status = 'recompensada' then 'referral.rewarded' else 'referral.cancelled' end,
    jsonb_build_object('referral_id', p_id, 'previous_status', v_row.status, 'note', nullif(trim(p_note), '')));
end; $$;
