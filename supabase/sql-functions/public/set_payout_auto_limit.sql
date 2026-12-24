CREATE OR REPLACE FUNCTION public.set_payout_auto_limit(p_limit_cents bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_old bigint;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_limit_cents is not null and p_limit_cents not between 1 and 99999999999 then
    raise exception 'invalid automatic advance limit' using errcode='22023';
  end if;
  select payout_auto_limit_cents into strict v_old from public.platform_settings where singleton for update;
  if v_old is not distinct from p_limit_cents then return; end if;
  update public.platform_settings set payout_auto_limit_cents=p_limit_cents where singleton;
  insert into public.audit_events(actor_id,event_type,details)
  values((select auth.uid()),'finance.payout_auto_limit_changed',
    jsonb_build_object('before_cents',v_old,'after_cents',p_limit_cents));
end;
$$;
