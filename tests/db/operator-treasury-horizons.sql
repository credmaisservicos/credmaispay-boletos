-- requires: payment-method-exclusivity.sql
do $$
declare
  v_store uuid:=current_setting('qa.payments.store')::uuid;
  v_owner uuid:=current_setting('qa.payments.owner')::uuid;
  v_sale uuid:=current_setting('qa.payments.sale')::uuid;
  v_finance uuid:=gen_random_uuid();
  v_day date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_month date:=date_trunc('month',v_day::timestamp)::date;
  v_payout bigint;
  v_commission bigint;
  v_payout_id uuid;
  v_totals record;
  v_from timestamptz:='2099-01-01 00:00:00+00';
  v_to timestamptz:='2099-02-01 00:00:00+00';
  v_data jsonb;
begin
  insert into auth.users(id,email) values(v_finance,v_finance||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_finance,'operator','finance');
  update public.agreements set status='cancelled' where id=current_setting('qa.payments.agreement')::uuid;
  update public.sales set installment_count=4,total_installments_cents=20000,entry_cents=0 where id=v_sale;
  update public.installments set status='paid',due_on=v_day-20,paid_at=(v_day-20)::timestamp at time zone 'America/Sao_Paulo',
    paid_method='manual',paid_amount_cents=5000 where id=current_setting('qa.payments.installment')::uuid;
  update public.installments set due_on=v_day-10,status='overdue',paid_at=null,paid_amount_cents=null where id=current_setting('qa.payments.installment2')::uuid;
  insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents) values
    (v_store,v_sale,3,v_day+4,4000),(v_store,v_sale,4,v_day+20,6000);
  perform private.create_sale_advance(v_sale);
  update public.store_payouts set status='pending',approved_at=now() where sale_id=v_sale and source='advance' returning id,amount_cents,commission_cents into v_payout_id,v_payout,v_commission;
  if v_payout is null then raise exception 'test advance missing'; end if;
  insert into public.operator_expenses(competence,category,description,amount_cents,status,created_by,updated_by)
    values(v_month,'tecnologia','Synthetic planned expense',700,'planned',v_owner,v_owner);
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_finance,'aal','aal2')::text,true);
  set local role authenticated;
  v_data:=public.operator_treasury_horizons();
  if v_data->'history'->0->>'observed_cents' is distinct from '10000' or v_data->'history'->0->>'on_time_cents' is distinct from '5000'
    or v_data->'horizons'->0->>'scheduled_cents' is distinct from '4000' or v_data->'horizons'->0->>'estimated_cents' is distinct from '2000'
    or v_data->'horizons'->1->>'estimated_cents' is distinct from '5000'
    or v_data->'horizons'->0->>'payouts_dated_cents' is distinct from v_payout::text
    or v_data->'horizons'->0->>'expenses_undated_cents' is distinct from '700' then
    raise exception 'incorrect actual-rate forecast or date/reserve rule: %',v_data; end if;
  reset role;
  update public.store_payouts set status='completed',completed_at=v_from+interval '1 hour' where id=v_payout_id;
  set local role authenticated;
  select * into strict v_totals from public.operator_completed_payout_totals(v_from,v_to);
  if v_totals.amount_cents is distinct from v_payout or v_totals.commission_cents is distinct from v_commission then
    raise exception 'completed payout totals omitted the recorded amount or commission: %',v_totals; end if;
  begin
    perform * from public.operator_completed_payout_totals(v_to,v_from);
    raise exception 'invalid payout period was accepted';
  exception when invalid_parameter_value then null; end;
  reset role;

  update public.agreements set status='active' where id=current_setting('qa.payments.agreement')::uuid;
  update public.agreement_installments set due_on=v_day+5 where id=current_setting('qa.payments.agreement_item')::uuid;
  update public.store_payouts set status='failed' where id=v_payout_id;
  set local role authenticated;
  v_data:=public.operator_treasury_horizons();
  if v_data->'horizons'->0->>'scheduled_cents' is distinct from '9000' or v_data->'horizons'->0->'estimated_cents' is distinct from 'null'::jsonb
    or v_data->'horizons'->0->>'payouts_dated_cents' is distinct from '0' or v_data->'horizons'->0->>'payouts_undated_cents' is distinct from v_payout::text then
    raise exception 'forecast invented comparable agreement data or a date for the failed transfer'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_owner,'aal','aal2')::text,true);
  begin perform public.operator_treasury_horizons();
    raise exception 'store user read platform forecast'; exception when insufficient_privilege then null; end;
  begin
    perform * from public.operator_completed_payout_totals(v_from,v_to);
    raise exception 'store user read payout totals'; exception when insufficient_privilege then null; end;
  reset role;
end;
$$;
