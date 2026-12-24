-- requires: store-delivery-isolation.sql
-- Compare the ledger, the per-store dashboard, and the filtered drill-down under authenticated RLS.
reset role;
do $$
declare
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_sale uuid:=current_setting('qa.delivery.sale_a')::uuid;
  v_other uuid:=current_setting('qa.delivery.store_b')::uuid;
  v_other_sale uuid:=current_setting('qa.delivery.sale_b')::uuid;
  v_agreement uuid:=gen_random_uuid();
  v_op uuid:=gen_random_uuid();
  d date:=(now() at time zone 'America/Sao_Paulo')::date;
  summary record; dashboard record; detail jsonb;
begin
  insert into auth.users(id,email) values(v_op,v_op||'@qa.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_op,'operator','finance');
  insert into public.holidays(day,name) values(d-1,'QA calendário de recebimentos') on conflict(day) do nothing;
  insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents,status,paid_amount_cents,paid_at)
    values(v_store,v_sale,1,d-9,10000,'paid',10300,now()),(v_other,v_other_sale,1,d-1,10000,'scheduled',null,null);
  insert into public.agreements(id,store_id,sale_id,status,original_cents,late_charges_cents,discount_cents,total_cents,
    installment_count,store_share_cents,created_by)
    values(v_agreement,v_store,v_sale,'active',10000,0,0,10000,2,0,current_setting('qa.delivery.user_a')::uuid);
  insert into public.agreement_installments(agreement_id,store_id,number,due_on,amount_cents,status,paid_at)
    values(v_agreement,v_store,1,d-6,5000,'paid',now()),(v_agreement,v_store,2,d-1,5000,'open',null);
  perform set_config('request.headers','{}',true);
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_op,'aal','aal2')::text,true);
  set local role authenticated;
  select * into strict dashboard from public.operator_dashboard(d) where store_id=v_store;
  select * into strict summary from public.operator_receivables_summary(v_store,d,d) where view='pagos';
  detail:=public.operator_billing_installment_page(d,v_store,null,'recebimentos:pagos','DELIVERY A',1,d,d);
  if dashboard.received_cents<>15300 or dashboard.open_cents<>5000 or dashboard.overdue_cents<>0
    or summary.amount_cents<>15300 or summary.installment_count<>2 or detail->>'total' is distinct from '2'
    or (select sum((r->>'amount_cents')::bigint) from jsonb_array_elements(detail->'rows') r)<>15300 then
    raise exception 'dashboard/summary/page disagreement: %, %, %', dashboard,summary,detail;
  end if;
  if exists(select 1 from public.collection_queue_today() where sale_id=v_other_sale)
    or exists(select 1 from public.operator_receivables_summary(v_other) where view='atrasados')
    or public.operator_billing_installment_page(d,v_other,null,'vencidas',null,1)->>'total' is distinct from '0'
    or public.operator_billing_installment_page(d,v_other,null,'recebimentos:proximos',null,1)->>'total' is distinct from '1' then
    raise exception 'holiday installment treated as overdue';
  end if;
  reset role;
end;
$$;
