CREATE OR REPLACE FUNCTION public.store_cash_register_record(p_store uuid, p_session uuid, p_request_key uuid, p_kind text, p_amount_cents bigint, p_reason text, p_revision bigint) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid:=private.store_module_access('caixa_ler');
  v_actor uuid:=(select auth.uid());
  v_reason text:=nullif(btrim(p_reason),'');
  v_now timestamptz;
  v_session public.store_cash_sessions;
  v_existing public.store_cash_movements;
  v_revision bigint;
  v_expected bigint;
  v_difference bigint;
  v_id uuid;
begin
  if v_actor is null or p_store is distinct from v_store or not (select private.store_can('caixa_lancar'))
    or coalesce(public.store_billing_block(v_store),true) then raise exception 'cash register write access required' using errcode='42501'; end if;
  if p_request_key is null or p_kind is null or p_kind not in ('open','supply','expense','withdrawal','close')
    or p_amount_cents is null or p_amount_cents not between 0 and 99999999999
    or (v_reason is not null and length(v_reason) not between 3 and 400)
    or (p_kind not in ('open','close') and (p_amount_cents=0 or v_reason is null))
    or (p_kind='open')<>(p_session is null) or (p_kind='close')<>(p_revision is not null) or p_revision<0 then
    raise exception 'invalid cash register operation' using errcode='22023';
  end if;
  perform private.store_cash_register_lock(v_store);
  select * into v_existing from public.store_cash_movements where store_id=v_store and request_key=p_request_key;
  if found then
    if v_existing.actor_id is distinct from v_actor or v_existing.kind is distinct from p_kind
      or (p_kind<>'open' and v_existing.session_id is distinct from p_session) or v_existing.amount_cents is distinct from p_amount_cents
      or v_existing.reason is distinct from v_reason or v_existing.revision is distinct from p_revision then
      raise exception 'cash register request payload changed' using errcode='P2001';
    end if;
    return v_existing.id;
  end if;
  select * into v_session from public.store_cash_sessions where store_id=v_store and closed_at is null;
  v_now:=clock_timestamp();
  if p_kind='open' then
    if v_session.id is not null then raise exception 'cash session already open' using errcode='55000'; end if;
    insert into public.store_cash_sessions(store_id,opened_at,opening_cents) values(v_store,v_now,p_amount_cents) returning * into v_session;
  elsif v_session.id is distinct from p_session then
    raise exception 'cash session no longer open' using errcode='55000';
  end if;
  if p_kind in ('expense','withdrawal','close') then
    select b.expected_cents,b.revision into v_expected,v_revision from private.store_cash_register_balance(v_store,v_session.id,v_session.opening_cents) b;
    if p_kind='close' then
      if v_revision is distinct from p_revision then raise exception 'cash changed since count' using errcode='P4091'; end if;
      v_difference:=p_amount_cents-v_expected;
      if v_difference<>0 and v_reason is null then raise exception 'cash difference requires a reason' using errcode='22023'; end if;
      update public.store_cash_sessions set closed_at=v_now where id=v_session.id and store_id=v_store;
    elsif p_amount_cents>v_expected then
      raise exception 'cash operation exceeds drawer balance' using errcode='23514';
    end if;
  end if;
  insert into public.store_cash_movements(store_id,session_id,request_key,actor_id,kind,amount_cents,reason,expected_cents,difference_cents,revision,happened_at)
    values(v_store,v_session.id,p_request_key,v_actor,p_kind,p_amount_cents,v_reason,case when p_kind='close' then v_expected end,v_difference,p_revision,v_now)
    returning id into v_id;
  insert into public.audit_events(store_id,actor_id,event_type,details) values(v_store,v_actor,'store_cash.'||p_kind,
    jsonb_strip_nulls(jsonb_build_object('session_id',v_session.id,'movement_id',v_id,'amount_cents',p_amount_cents,
      'expected_cents',case when p_kind='close' then v_expected end,'difference_cents',v_difference)));
  return v_id;
end;
$$;
