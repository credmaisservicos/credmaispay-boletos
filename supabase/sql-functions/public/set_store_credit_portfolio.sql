CREATE OR REPLACE FUNCTION public.set_store_credit_portfolio(p_store_id uuid, p_limit_cents bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_previous bigint;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_limit_cents<0 or p_limit_cents>999999999999 then raise exception 'invalid portfolio ceiling' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('store-credit:'||p_store_id,0));
  select credit_portfolio_limit_cents into v_previous from public.stores where id=p_store_id for update;
  if not found then raise exception 'store not found' using errcode='P0002'; end if;
  if v_previous is not distinct from p_limit_cents then return; end if;
  update public.stores set credit_portfolio_limit_cents=p_limit_cents where id=p_store_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(p_store_id,(select auth.uid()),'store.credit_portfolio_changed',
    jsonb_build_object('previous_cents',v_previous,'limit_cents',p_limit_cents));
end;
$$;
