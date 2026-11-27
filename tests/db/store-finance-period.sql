-- requires: payment-method-exclusivity.sql
do $$
declare
  v_store uuid:=current_setting('qa.payments.store')::uuid;
  v_owner uuid:=current_setting('qa.payments.owner')::uuid;
  v_sale uuid:=current_setting('qa.payments.sale')::uuid;
  v_staff uuid:=gen_random_uuid();
  v_other uuid:=gen_random_uuid();
  v_from date:=(now() at time zone 'America/Sao_Paulo')::date-20;
  v_to date:=v_from+1;
  v_open timestamptz:=v_from::timestamp at time zone 'America/Sao_Paulo';
  v_next timestamptz:=(v_to+1)::timestamp at time zone 'America/Sao_Paulo';
  v_expected_payout bigint;
  v_current record;
  v_previous record;
begin
  if has_function_privilege('anon','public.store_finance_period(date,date)','execute') then
    raise exception 'public financial period accessible anonymously';
  end if;
  insert into auth.users(id,email) values(v_staff,v_staff||'@example.invalid');
  insert into public.user_memberships(user_id,store_id,role,staff_profile,staff_permissions)
  values(v_staff,v_store,'store_staff','vendedor','{"caixa_ler":true,"repasses_ler":false}'::jsonb);
  insert into public.stores(id,name,slug) values(v_other,'Outra loja QA','finance-other-'||v_other);
  insert into public.store_retail_sales(store_id,request_key,request_fingerprint,payment_method,total_cents,sold_by,paid_at)
  values(v_store,gen_random_uuid(),repeat('1',64),'pix',120,v_owner,v_open-interval '1 second'),
    (v_store,gen_random_uuid(),repeat('2',64),'pix',230,v_owner,v_open),
    (v_store,gen_random_uuid(),repeat('3',64),'cash',340,v_owner,v_next),
    (v_other,gen_random_uuid(),repeat('4',64),'cash',999,v_owner,v_open);
  update public.sales set created_at=v_open,entry_cents=0 where id=v_sale;
  perform private.create_sale_advance(v_sale);
  update public.installments set status='paid',paid_method='manual',paid_at=v_open,paid_amount_cents=5500
  where id=current_setting('qa.payments.installment')::uuid;
  update public.store_payouts set status='completed',completed_at=v_open where sale_id=v_sale and source='advance'
  returning amount_cents into v_expected_payout;
  if v_expected_payout is null then raise exception 'fixture did not create the native advance'; end if;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_owner,'aal','aal2')::text,true);
  set local role authenticated;
  select * into strict v_current from public.store_finance_period(v_from,v_to) where period='current';
  select * into strict v_previous from public.store_finance_period(v_from,v_to) where period='previous';
  if (v_current.starts_on,v_current.ends_on,v_current.retail_cents,v_current.payout_cents,v_current.paid_cents,v_current.sales_cents)
    is distinct from (v_from,v_to,230::bigint,v_expected_payout,5500::bigint,10000::bigint) then
    raise exception 'selected totals ignored the São Paulo boundary, exact paid value or tenant scope: %',row_to_json(v_current);
  end if;
  if (v_previous.starts_on,v_previous.ends_on,v_previous.retail_cents,v_previous.payout_cents,v_previous.paid_cents,v_previous.sales_cents)
    is distinct from (v_from-2,v_from-1,120::bigint,0::bigint,0::bigint,0::bigint) then
    raise exception 'previous period is not adjacent and equal in duration: %',row_to_json(v_previous);
  end if;
  begin
    perform public.store_finance_period(v_to,v_from);
    raise exception 'reversed period was allowed';
  exception when invalid_parameter_value then null; end;
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_other)::text,true);
  begin
    perform public.store_finance_period(v_from,v_to);
    raise exception 'a foreign store header changed the aggregate scope';
  exception when insufficient_privilege then null; end;
  perform set_config('request.headers','{}',true);
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_staff,'aal','aal2')::text,true);
  select * into strict v_current from public.store_finance_period(v_from,v_to) where period='current';
  if v_current.payout_cents is not null or v_current.retail_cents is distinct from 230::bigint then
    raise exception 'cash-only role saw transfers or lost its permitted receipts';
  end if;
  reset role;
  update public.user_memberships set staff_permissions='{"caixa_ler":false,"repasses_ler":true}'::jsonb where user_id=v_staff;
  set local role authenticated;
  begin
    perform public.store_finance_period(v_from,v_to);
    raise exception 'transfer-only role saw store cash totals';
  exception when insufficient_privilege then null; end;
  reset role;
end;
$$;
