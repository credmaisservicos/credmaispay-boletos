-- requires: payment-method-exclusivity.sql
do $$
declare
  v_store uuid:=current_setting('qa.payments.store')::uuid;
  v_owner uuid:=current_setting('qa.payments.owner')::uuid;
  v_finance uuid:=gen_random_uuid(); v_analyst uuid:=gen_random_uuid();
  v_day date:=(now() at time zone 'America/Sao_Paulo')::date-2;
  v_paid timestamptz:=v_day::timestamp at time zone 'America/Sao_Paulo';
  v_row jsonb;
begin
  insert into auth.users(id,email) values(v_finance,v_finance||'@example.invalid'),(v_analyst,v_analyst||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_finance,'operator','finance'),(v_analyst,'operator','analyst');
  update public.stores set segment='otica' where id=v_store;
  -- The reused fixture ends with a pending 5000-cent entry. This sale's 9000-cent principal is financed in full.
  update public.sales set sale_amount_cents=9000,entry_cents=0 where id=current_setting('qa.payments.sale')::uuid;
  update public.installments set status='paid',paid_at=v_paid,paid_method='manual',paid_amount_cents=5300,late_charges_cents=300
    where id=current_setting('qa.payments.installment')::uuid;
  update public.installments set status='paid',paid_at=v_paid,paid_amount_cents=null
    where id=current_setting('qa.payments.installment2')::uuid;
  update public.agreement_installments set status='paid',paid_at=v_paid,paid_amount_cents=4500,late_charges_cents=50
    where id=current_setting('qa.payments.agreement_item')::uuid;
  insert into public.bureau_consultations(store_id,requested_by,source,document_type,document,items,item_prices,status,provider_id,provider_cost_cents,sandbox,consent_at,created_at,finished_at)
    values(v_store,v_owner,'store','cpf','68000000110',array['synthetic'],'{}','concluido','fin-bureau-synthetic-1',600,false,v_paid-interval '1 day',v_paid-interval '1 day',v_paid),
      (v_store,v_owner,'store','cpf','68000000111',array['synthetic'],'{}','concluido','fin-bureau-sandbox',3000,true,v_paid,v_paid,v_paid),
      (v_store,v_owner,'store','cpf','68000000112',array['synthetic'],'{}','processando',null,900,false,v_paid,v_paid,null);

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_finance,'aal','aal2')::text,true);
  set local role authenticated;
  v_row:=public.operator_receipt_components(v_day,v_day,v_store,'otica')->0;
  if v_row->>'received_cents' is distinct from '9800' or v_row->>'principal_cents' is distinct from '4500'
    or v_row->>'contract_charges_cents' is distinct from '500' or v_row->>'late_charges_cents' is distinct from '350'
    or v_row->>'unallocated_cents' is distinct from '4450' or v_row->>'missing_amount_count' is distinct from '1'
    or v_row->>'refunds_cents' is distinct from '0' or v_row->>'bureau_cost_cents' is distinct from '600' then
    raise exception 'reported charge split, missing amount or source evidence incorrect: %',v_row; end if;
  v_row:=public.operator_receipt_components(v_day,v_day,v_store,'oficina')->0;
  if v_row->>'received_cents' is distinct from '0' or v_row->>'bureau_cost_cents' is distinct from '0' then raise exception 'segment did not scope both bases'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_analyst,'aal','aal2')::text,true);
  begin perform public.operator_receipt_components(v_day,v_day,v_store,null);
    raise exception 'analyst could read provider cost composition'; exception when insufficient_privilege then null; end;
  reset role;
end;
$$;
