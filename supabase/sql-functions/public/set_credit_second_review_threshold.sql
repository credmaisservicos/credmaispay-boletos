CREATE OR REPLACE FUNCTION public.set_credit_second_review_threshold(p_cents bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_previous bigint;
begin
  if not (select private.operator_can('admin')) then
    raise exception 'admin operator required' using errcode = '42501';
  end if;
  if not (select private.recent_mfa(300)) then
    raise exception 'recent mfa required' using errcode = '28000';
  end if;
  if p_cents is null or p_cents not between 0 and 100000000 then
    raise exception 'invalid review threshold' using errcode = '22023';
  end if;
  select credit_second_review_threshold_cents into strict v_previous from public.platform_settings where singleton for update;
  if v_previous = p_cents then return; end if;
  update public.platform_settings
  set credit_second_review_threshold_cents = p_cents, updated_by = (select auth.uid()), updated_at = now()
  where singleton;
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'settings.changed',
    jsonb_build_object('area', 'credit_second_review_threshold', 'previous_cents', v_previous, 'threshold_cents', p_cents));
end;
$$;
