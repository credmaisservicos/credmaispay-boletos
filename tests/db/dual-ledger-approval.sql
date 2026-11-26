-- requires: payment-method-exclusivity.sql
do $$
declare
  v_admin uuid:=gen_random_uuid(); v_finance uuid:=gen_random_uuid();
  v_installment uuid:=current_setting('qa.payments.installment2')::uuid;
  v_fee uuid; v_fee_request uuid; v_loss_request uuid;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_claims jsonb:=jsonb_build_object('role','authenticated','aal','aal2',
    'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))));
begin
  insert into auth.users(id,email) values(v_admin,v_admin||'@example.invalid'),(v_finance,v_finance||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_admin,'operator','admin'),(v_finance,'operator','finance');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
    values(gen_random_uuid(),v_admin,'verified','totp',now(),now()),(gen_random_uuid(),v_finance,'verified','totp',now(),now());
  update public.installments set due_on=v_today-100 where id=v_installment;
  insert into public.store_fees(store_id,kind,reference_month,amount_cents,due_on)
    values(current_setting('qa.payments.store')::uuid,'monthly',date_trunc('month',v_today)::date,5000,v_today) returning id into v_fee;

  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_admin))::text,true);
  set local role authenticated;
  perform public.set_dual_approval_limit(0);
  if public.mark_store_fee_paid(v_fee,v_today,'Recibo QA') is distinct from 'awaiting_second'
    or public.write_off_installment(v_installment,'Perda QA') is distinct from 'awaiting_second' then
    raise exception 'the first ledger actions did not create a pending review';
  end if;
  select id into v_fee_request from public.pending_ledger_approvals(0) where object_id=v_fee;
  select id into v_loss_request from public.pending_ledger_approvals(0) where object_id=v_installment;
  if v_fee_request is null or v_loss_request is null then raise exception 'the review queue lost an item'; end if;
  if public.mark_store_fee_paid(v_fee,v_today,'Recibo QA',v_fee_request) is distinct from 'own_request'
    or public.write_off_installment(v_installment,'Perda QA',v_loss_request) is distinct from 'own_request' then
    raise exception 'the first actor approved their own ledger requests';
  end if;
  if (select status from public.store_fees where id=v_fee)<>'open'
    or (select written_off_at from public.installments where id=v_installment) is not null then
    raise exception 'an unapproved change reached the ledger';
  end if;

  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_finance))::text,true);
  if public.mark_store_fee_paid(v_fee,v_today,'Recibo QA') is distinct from 'awaiting_second' then
    raise exception 'the direct form bypassed review of the saved action';
  end if;
  if public.mark_store_fee_paid(v_fee,v_today-1,'Recibo QA',v_fee_request) is distinct from 'changed' then
    raise exception 'the reviewer could change the payment date';
  end if;
  if public.mark_store_fee_paid(v_fee,v_today,'Recibo QA') is distinct from 'awaiting_second' then
    raise exception 'the invalidated request could not be restarted';
  end if;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_admin))::text,true);
  select id into v_fee_request from public.pending_ledger_approvals(0) where object_id=v_fee;
  if public.mark_store_fee_paid(v_fee,v_today,'Recibo QA',v_fee_request) is distinct from 'approved' then
    raise exception 'the unchanged fee payment was not recorded';
  end if;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_finance))::text,true);
  if public.write_off_installment(v_installment,'Perda QA',v_loss_request) is distinct from 'approved' then
    raise exception 'the unchanged loss was not recorded';
  end if;
  reset role;
  if not exists(select 1 from public.store_fees where id=v_fee and status='paid' and paid_method='manual' and note='Recibo QA')
    or not exists(select 1 from public.installments where id=v_installment and written_off_at is not null and status<>'paid') then
    raise exception 'the second approval did not apply the exact accounting changes';
  end if;
end;
$$;
