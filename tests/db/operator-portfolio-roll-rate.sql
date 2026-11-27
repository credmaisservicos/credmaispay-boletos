-- requires: payment-method-exclusivity.sql
do $$
declare
  v_store uuid:=current_setting('qa.payments.store')::uuid;
  v_first uuid:=current_setting('qa.payments.installment')::uuid;
  v_second uuid:=current_setting('qa.payments.installment2')::uuid;
  v_other uuid:=gen_random_uuid(); v_operator uuid:=gen_random_uuid();
  v_day date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_month date:=date_trunc('month',v_day::timestamp)::date;
  v_previous date:=(v_month-interval '1 month')::date;
  v_expected_next integer:=private.operator_portfolio_bucket(v_day-(v_month-20));
  v_result jsonb;
begin
  insert into auth.users(id,email) values(v_operator,v_operator||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_operator,'operator','finance');
  insert into public.stores(id,name,slug,segment,active) values(v_other,'Prior capture only','roll-other-'||v_other,'otica',false);
  update public.stores set segment='oficina' where id=v_store;
  update public.installments set due_on=v_month-20 where id=v_first;
  update public.installments set status='paid',paid_at=now(),paid_method='manual',paid_amount_cents=amount_cents where id=v_second;
  insert into private.operator_roll_snapshots(store_id,month_start,captured_at,segment) values
    (v_store,v_previous,v_previous::timestamp at time zone 'America/Sao_Paulo','otica'),
    (v_other,v_previous,v_previous::timestamp at time zone 'America/Sao_Paulo','otica');
  insert into private.operator_roll_items(store_id,month_start,item_kind,item_id,bucket,amount_cents) values
    (v_store,v_previous,'installment',v_first,0,5000),(v_store,v_previous,'installment',v_second,2,5000),
    (v_other,v_previous,'installment',gen_random_uuid(),1,35000);

  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  if public.capture_operator_portfolio_months()<1 or public.capture_operator_portfolio_months()<>0 then raise exception 'current capture not idempotent'; end if;
  reset role;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_operator,'aal','aal2')::text,true);
  set local role authenticated;
  v_result:=public.operator_portfolio_roll_rate(null,'otica');
  if jsonb_array_length(v_result->'months')<>11 or v_result->'months'->0->>'unit_count' is distinct from '1'
    or v_result->'months'->1->>'unit_count' is distinct from '0' or v_result->'months'->1->'transitions' is distinct from '[]'::jsonb
    or not exists(select 1 from jsonb_array_elements(v_result->'months'->0->'transitions') r where r->>'source_bucket'='0'
      and r->>'destination_bucket'=v_expected_next::text and r->>'item_count'='1' and r->>'opening_cents'='5000')
    or not exists(select 1 from jsonb_array_elements(v_result->'months'->0->'transitions') r where r->>'source_bucket'='2'
      and r->>'destination_bucket'='6' and r->>'item_count'='1') then raise exception 'transition or evidence coverage incorrectly reported: %',v_result; end if;
  if public.operator_portfolio_roll_rate(v_store,'oficina')->'months'->0->>'unit_count' is distinct from '0' then
    raise exception 'segment of the destination was used instead of the stored origin'; end if;
  begin perform public.capture_operator_portfolio_months(); raise exception 'operator wrote settlement snapshots'; exception when insufficient_privilege then null; end;
  reset role;
end;
$$;
