do $$
declare
  v_finance uuid:=gen_random_uuid();
  v_event uuid:=gen_random_uuid();
  v_claims jsonb;
  v_statement text;
  v_review uuid;
begin
  insert into auth.users(id,email) values(v_finance,v_finance||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_finance,'operator','finance');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
  values(gen_random_uuid(),v_finance,'verified','totp',now(),now());
  insert into public.provider_webhook_events(id,provider,event_id,charge_id,amount_cents,processed_at,outcome)
  values(v_event,'asaas','evt-step-up-'||v_event,'pay-step-up-'||v_event,5000,now(),'unknown_charge');
  v_claims:=jsonb_build_object('role','authenticated','aal','aal2','sub',v_finance,
    'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now()))-301)));
  perform set_config('request.jwt.claims',v_claims::text,true);
  set local role authenticated;
  foreach v_statement in array array[
    format('select public.claim_asaas_webhook_retry(%L,''sandbox'')',v_event),
    format('select public.inspect_stuck_asaas_payout(%L)',v_event),
    format('select public.request_reconciliation_link(%L,''installment'',%L,''Registro QA'',''Comprovante QA'')',v_event,v_event),
    format('select public.inspect_reconciliation_link(%L)',v_event),
    format('select public.reprocess_reconciliation_payment(%L,''unknown_charge'',''Registro QA'',''Comprovante QA'')',v_event),
    format('select public.record_external_reconciliation(''unknown_charge'',%L,''unknown_charge'',''verified_no_movement'',''Registro QA'',''Comprovante QA'')',v_event),
    format('select public.reopen_reconciliation_review(%L,''Registro QA'')',v_event)
  ] loop
    begin
      execute v_statement;
      raise exception 'expired confirmation authorized reconciliation: %',v_statement;
    exception when invalid_authorization_specification then null;
    end;
  end loop;
  perform set_config('request.jwt.claims',jsonb_set(v_claims,'{amr,0,timestamp}',to_jsonb(floor(extract(epoch from now()))))::text,true);
  perform public.record_external_reconciliation('unknown_charge',v_event::text,'unknown_charge',
    'verified_no_movement','Registro QA','Comprovante QA');
  select id into v_review from public.reconciliation_reviews where ref=v_event::text;
  perform public.reopen_reconciliation_review(v_review,'Reabertura QA');
  reset role;
  if not exists(select 1 from public.reconciliation_reviews where id=v_review and reviewed_by=v_finance and reopened_by=v_finance) then
    raise exception 'recent confirmation did not allow review and reopening';
  end if;
end;
$$;
