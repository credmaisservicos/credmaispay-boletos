-- requires: payment-method-exclusivity.sql
do $$
declare
  v_finance uuid:=gen_random_uuid();
  v_analyst uuid:=gen_random_uuid();
  v_fee uuid;
  v_installment uuid:=current_setting('qa.payments.installment2')::uuid;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_claims jsonb;
begin
  insert into auth.users(id,email)
  values(v_finance,v_finance||'@example.invalid'),(v_analyst,v_analyst||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role)
  values(v_finance,'operator','finance'),(v_analyst,'operator','analyst');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
  values(gen_random_uuid(),v_finance,'verified','totp',now(),now()),
    (gen_random_uuid(),v_analyst,'verified','totp',now(),now());
  update public.installments set due_on=v_today-100 where id=v_installment;
  insert into public.store_fees(store_id,kind,reference_month,amount_cents,due_on)
  values(current_setting('qa.payments.store')::uuid,'monthly',date_trunc('month',v_today)::date,5000,v_today)
  returning id into v_fee;

  v_claims:=jsonb_build_object('role','authenticated','aal','aal2','sub',v_finance,
    'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now()))-301)));
  perform set_config('request.jwt.claims',v_claims::text,true);
  set local role authenticated;
  begin
    perform public.write_off_installment(v_installment,'Perda contábil QA');
    raise exception 'expired confirmation recorded a loss';
  exception when invalid_authorization_specification then null; end;
  begin
    perform public.mark_store_fee_paid(v_fee,v_today,'Recebimento QA');
    raise exception 'expired confirmation recorded a manual fee receipt';
  exception when invalid_authorization_specification then null; end;

  v_claims:=jsonb_set(v_claims,'{amr,0,timestamp}',to_jsonb(floor(extract(epoch from now()))));
  perform set_config('request.jwt.claims',jsonb_set(v_claims,'{sub}',to_jsonb(v_analyst::text))::text,true);
  begin
    perform public.mark_store_fee_paid(v_fee,v_today,'Recebimento QA');
    raise exception 'analyst recorded a receipt without the finance capability';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',v_claims::text,true);
  perform public.write_off_installment(v_installment,'Perda contábil QA');
  perform public.mark_store_fee_paid(v_fee,v_today,'Recebimento QA');
  reset role;
  if not exists(select 1 from public.installments where id=v_installment and written_off_at is not null and status<>'paid')
    or not exists(select 1 from public.store_fees where id=v_fee and status='paid' and paid_method='manual') then
    raise exception 'recent confirmation did not allow recording the intended ledger entries';
  end if;
end;
$$;
