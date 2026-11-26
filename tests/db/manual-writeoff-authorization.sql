-- requires: payment-method-exclusivity.sql
do $$
declare
  v_finance uuid:=gen_random_uuid();
  v_other uuid:=gen_random_uuid();
  v_sale uuid:=current_setting('qa.payments.sale')::uuid;
  v_installment uuid:=current_setting('qa.payments.installment2')::uuid;
  v_reservation uuid;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_stale jsonb;
  v_recent jsonb;
begin
  insert into auth.users(id,email) values(v_finance,v_finance||'@example.invalid'),(v_other,v_other||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role)
  values(v_finance,'operator','finance'),(v_other,'operator','finance');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
  values(gen_random_uuid(),v_finance,'verified','totp',now(),now()),(gen_random_uuid(),v_other,'verified','totp',now(),now());
  insert into public.sale_payment_creations(sale_id,kind,installment_id,expires_at)
  values(v_sale,'manual_writeoff',v_installment,now()+interval '2 minutes') returning reservation_id into v_reservation;
  v_stale:=jsonb_build_object('role','authenticated','aal','aal2','sub',v_finance,
    'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now()))-301)));
  v_recent:=jsonb_set(v_stale,'{amr,0,timestamp}',to_jsonb(floor(extract(epoch from now()))));
  perform set_config('request.jwt.claims',v_stale::text,true);
  set local role authenticated;
  begin
    perform public.mark_installment_paid(v_installment,v_today,'Recebimento QA',5000,v_reservation);
    raise exception 'payment settled without an authorized reservation';
  exception when invalid_authorization_specification then null; end;
  begin
    perform public.authorize_manual_payment_writeoff(v_reservation,v_today,5000);
    raise exception 'old code authorized cancellation';
  exception when invalid_authorization_specification then null; end;

  perform set_config('request.jwt.claims',v_recent::text,true);
  perform public.authorize_manual_payment_writeoff(v_reservation,v_today,5000);
  begin
    perform public.mark_installment_paid(v_installment,v_today,'Recebimento QA',5000,v_reservation);
    raise exception 'settlement preceded provider cancellation';
  exception when invalid_authorization_specification then null; end;
  reset role;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  perform public.invalidate_manual_payment_pix(v_reservation);
  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claims',jsonb_set(v_recent,'{sub}',to_jsonb(v_other::text))::text,true);
  begin
    perform public.mark_installment_paid(v_installment,v_today,'Recebimento QA',5000,v_reservation);
    raise exception 'another operator consumed the reservation';
  exception when invalid_authorization_specification then null; end;
  perform set_config('request.jwt.claims',v_stale::text,true);
  begin
    perform public.mark_installment_paid(v_installment,v_today,'Recebimento QA',null,v_reservation);
    raise exception 'the amount changed after authorization';
  exception when invalid_authorization_specification then null; end;
  perform public.mark_installment_paid(v_installment,v_today,'Recebimento QA',5000,v_reservation);
  reset role;
  if not exists(select 1 from public.installments where id=v_installment and status='paid' and paid_amount_cents=5000)
    or exists(select 1 from public.sale_payment_creations where reservation_id=v_reservation) then
    raise exception 'authorized reservation did not settle exactly once';
  end if;
end;
$$;
