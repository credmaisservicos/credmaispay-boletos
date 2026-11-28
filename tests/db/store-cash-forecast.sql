-- requires: payment-method-exclusivity.sql
do $$
declare
  v_store uuid:=current_setting('qa.payments.store')::uuid;
  v_owner uuid:=current_setting('qa.payments.owner')::uuid;
  v_sale uuid:=current_setting('qa.payments.sale')::uuid;
  v_other uuid:=gen_random_uuid(); v_staff uuid:=gen_random_uuid();
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_reference timestamptz:=(v_today+4)::timestamp at time zone 'America/Sao_Paulo';
  v_payout bigint; v_forecast jsonb;
begin
  insert into auth.users(id,email) values(v_staff,v_staff||'@example.invalid');
  insert into public.user_memberships(user_id,store_id,role,staff_profile,staff_permissions)
    values(v_staff,v_store,'store_staff','vendedor','{"mensalidade_ler":true,"repasses_ler":false,"consultas_recarregar":false}'::jsonb);
  insert into public.stores(id,name,slug) values(v_other,'Another unit','forecast-other-'||v_other);
  update public.stores set monthly_fee_cents=22000,billing_start_on=v_today+1,monthly_fee_since=null where id=v_store;
  insert into public.store_fees(store_id,kind,reference_month,amount_cents,due_on) values
    (v_store,'monthly',v_today+1,8700,v_today+1),(v_other,'monthly',v_today+2,99999,v_today+2);
  insert into public.store_credit_topups(store_id,amount_cents,charge_id,pix_copy_paste,charge_expires_at) values
    (v_store,7000,'forecast-topup-qa','synthetic-pix',(v_today+4)::timestamp at time zone 'America/Sao_Paulo'),
    (v_store,8000,'forecast-expired-qa','expired-pix',now()-interval '1 second'),
    (v_other,9000,'forecast-foreign-qa','foreign-pix',(v_today+4)::timestamp at time zone 'America/Sao_Paulo');
  perform private.create_sale_advance(v_sale);
  update public.store_payouts set status='pending',approved_at=v_reference-interval '24 hours',eligible_at=v_reference where sale_id=v_sale and source='advance'
    returning amount_cents into v_payout;
  if v_payout is null or v_payout=0 then raise exception 'missing synthetic advance'; end if;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_owner,'aal','aal2')::text,true);
  set local role authenticated;
  v_forecast:=public.store_cash_forecast(v_today,v_today+45);
  if not exists(select 1 from jsonb_array_elements(v_forecast->'days') d where d->>'day'=(v_today+1)::text and d->>'fees_cents'='8700' and d->>'estimated_cents'='0')
    or not exists(select 1 from jsonb_array_elements(v_forecast->'days') d where d->>'day'=((v_today+1+interval '1 month')::date)::text and d->>'estimated_cents'='22000')
    or not exists(select 1 from jsonb_array_elements(v_forecast->'days') d where d->>'day'=(v_today+4)::text and d->>'advances_cents'=v_payout::text and d->>'topups_cents'='7000')
    or exists(select 1 from jsonb_array_elements(v_forecast->'days') d where d->>'day'=(v_today+2)::text) then
    raise exception 'forecast duplicated a fee, included a foreign/expired event or missed projected dates: %',v_forecast;
  end if;
  reset role;
  update public.store_payouts set approved_at=now()-interval '25 hours',eligible_at=now()-interval '1 hour' where sale_id=v_sale and source='advance';
  set local role authenticated;
  v_forecast:=public.store_cash_forecast(v_today,v_today+45);
  if v_forecast->>'undated_advances_cents' is distinct from v_payout::text or exists(select 1 from jsonb_array_elements(v_forecast->'days') d where d->>'advances_cents'<>'0') then
    raise exception 'late advance moved to a fictitious future date'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_staff,'aal','aal2')::text,true);
  v_forecast:=public.store_cash_forecast(v_today,v_today+45);
  if v_forecast->>'can_advances' is distinct from 'false' or v_forecast->>'can_topups' is distinct from 'false'
    or v_forecast->>'can_fees' is distinct from 'true' or v_forecast->'undated_advances_cents' is distinct from 'null'::jsonb
    or exists(select 1 from jsonb_array_elements(v_forecast->'days') d where d->>'day'=(v_today+4)::text) then
    raise exception 'forecast exposed other financial permissions'; end if;
  reset role;
end;
$$;
