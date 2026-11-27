-- requires: store-modules.sql
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.user_a'),'aal','aal2')::text,true);
set local role authenticated;
do $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_customer uuid := current_setting('qa.sm.customer_a')::uuid;
  v_quote uuid;
  v_application uuid;
begin
  v_quote := public.store_save_quotation(null,gen_random_uuid(),v_customer,'Produto da cotação QA',125001,7500,4,
    'fortnightly',v_today+7,v_today+2,'sent');
  v_application := public.store_convert_quotation(v_quote);
  if not exists (select from public.applications a where a.id=v_application and a.customer_id=v_customer
    and a.status='draft' and a.consent_at is null and a.buyer_company is null
    and a.proposed_sale_amount_cents=125001 and a.proposed_entry_cents=7500 and a.proposed_installment_count=4
    and a.proposed_payment_frequency='fortnightly' and a.proposed_installment_cents=29376
    and a.proposed_first_due_on=v_today+15 and a.sale_description='Produto da cotação QA') then
    raise exception 'native draft lost buyer, amounts, frequency, description or draft state';
  end if;
  if not exists (select from public.store_quotations q where q.id=v_quote and q.application_id=v_application
    and q.valid_until=v_today+7 and q.next_contact_on=v_today+2 and q.stage='converted') then
    raise exception 'operational quotation dates or origin were lost';
  end if;
  perform set_config('qa.sm.share_quote',v_quote::text,true);
  perform set_config('qa.sm.share_draft',v_application::text,true);
end $$;
reset role;

update public.stores set segment='pneus' where id=current_setting('qa.sm.store_a')::uuid;
update public.applications set buyer_company='{"cnpj":"12ABC34501DE35","legal_name":"Compradora QA","address":"Rua Fictícia, 123"}'
where id=current_setting('qa.sm.share_draft')::uuid;

set local role authenticated;
do $$declare v_application uuid; begin
  v_application := public.store_convert_quotation(current_setting('qa.sm.share_quote')::uuid);
  if v_application is distinct from current_setting('qa.sm.share_draft')::uuid
    or not exists(select from public.applications where id=v_application and buyer_company->>'cnpj'='12ABC34501DE35') then
    raise exception 'retry replaced the original draft or removed the buyer company already entered';
  end if;
end $$;
reset role;
