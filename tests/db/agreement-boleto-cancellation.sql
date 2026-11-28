-- requires: asaas-charge-recovery.sql
update public.agreements set status='cancelled' where id=current_setting('qa.payments.agreement')::uuid;
update public.installments set provider_charge_id='asaas:sandbox:pay_recovered_qa',boleto_url='https://example.invalid/old-boleto'
where id=current_setting('qa.payments.installment')::uuid;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',current_setting('qa.asaas.finance'))::text,true);
set local role authenticated;
do $$
declare
  v_sale uuid:=current_setting('qa.payments.sale')::uuid;
  v_item uuid:=current_setting('qa.payments.installment')::uuid;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_result jsonb;
  v_denied boolean:=false;
begin
  if public.reserve_agreement_boletos(v_sale,array[v_item],null,0,1000000,1,v_today+7) is not null then
    raise exception 'invalid terms reserved a payable boleto for cancellation';
  end if;
  v_result:=public.reserve_agreement_boletos(v_sale,array[v_item],null,0,0,1,v_today+7);
  if v_result->'boleto_charge_ids' is distinct from '["asaas:sandbox:pay_recovered_qa"]'::jsonb then
    raise exception 'agreement reservation must include the selected tracked boleto: %',v_result;
  end if;
  perform set_config('qa.agreement.claim',v_result->>'reservation_id',true);
  begin
    perform public.create_agreement(v_sale,array[v_item],0,0,1,v_today+7,null,null,(v_result->>'reservation_id')::uuid);
  exception when invalid_parameter_value then v_denied:=true;
  end;
  if not v_denied then raise exception 'agreement replaced a payable boleto'; end if;
end;
$$;
reset role;

select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select public.reconcile_reserved_installment_boleto(current_setting('qa.agreement.claim')::uuid,'asaas:sandbox:pay_recovered_qa');
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',current_setting('qa.asaas.finance'))::text,true);
set local role authenticated;
select public.create_agreement(current_setting('qa.payments.sale')::uuid,
  array[current_setting('qa.payments.installment')::uuid],0,0,1,(now() at time zone 'America/Sao_Paulo')::date+7,
  null,null,current_setting('qa.agreement.claim')::uuid);
reset role;
do $$
begin
  if not exists(select 1 from public.installments where id=current_setting('qa.payments.installment')::uuid
      and status='cancelled' and agreement_id is not null and provider_charge_id is null and boleto_url is null)
    or exists(select 1 from public.sale_payment_creations where reservation_id=current_setting('qa.agreement.claim')::uuid) then
    raise exception 'finalized agreement did not clear its old payment reference and reservation';
  end if;
  if not exists (
    select from public.agreement_installments_to_issue(current_date,100) candidate
    where candidate.agreement_installment_id in (
      select i.id from public.agreement_installments i where i.agreement_id=(
        select agreement_id from public.installments where id=current_setting('qa.payments.installment')::uuid
      )
    )
  ) then
    raise exception 'active agreement without a charge disappeared from the boleto issuance queue';
  end if;
end;
$$;
