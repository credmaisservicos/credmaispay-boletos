do $$
declare
  v_owner uuid:=gen_random_uuid();
  v_store uuid:=gen_random_uuid();
  v_customer uuid:=gen_random_uuid();
  v_application uuid:=gen_random_uuid();
  v_sale uuid:=gen_random_uuid();
  v_installment uuid:=gen_random_uuid();
  v_body text;
  v_digest text;
  v_signed text;
  v_claim jsonb;
  v_expected bigint;
  v_due date:=(now() at time zone 'America/Sao_Paulo')::date-10;
begin
  update public.platform_settings set late_fee_bps=150,late_interest_monthly_bps=60 where singleton;
  insert into auth.users(id,email) values(v_owner,v_owner||'@example.invalid');
  insert into public.stores(id,name,slug) values(v_store,'Loja QA','late-rates-'||v_store);
  insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by)
  values(v_customer,v_store,'Cliente QA','19100000146','','',v_owner);
  insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,
    proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
  values(v_application,gen_random_uuid(),v_store,v_customer,10000,0,1,10000,current_date-10,v_owner,now());
  insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
  values(v_sale,v_store,v_application,10000,0,1,10000,10000,v_owner);
  insert into public.installments(id,store_id,sale_id,installment_number,due_on,amount_cents)
  values(v_installment,v_store,v_sale,1,v_due,10000);
  set constraints all immediate;
  select body,body_sha256 into v_body,v_digest from public.sale_contracts where sale_id=v_sale;
  update public.platform_settings set late_fee_bps=200,late_interest_monthly_bps=100 where singleton;
  update public.sale_contracts set status='accepted',accepted_at=now(),accepted_name='Cliente QA',accepted_sha256=v_digest,
    accepted_pdf_sha256=repeat('a',64),accepted_pdf_path=v_sale||'/'||gen_random_uuid()||'.pdf',accepted_channel='customer_session'
  where sale_id=v_sale;
  if private.late_charges_cents(v_sale,10000,date '2026-12-01',date '2026-12-02') is distinct from 152 then
    raise exception 'new settings changed the fee printed in the accepted contract';
  end if;
  select body_sha256 into v_signed from public.sale_contracts where sale_id=v_sale and body=v_body;
  if v_signed is distinct from v_digest then raise exception 'rate capture modified signed text or digest'; end if;
  v_expected:=10000+private.late_charges_cents(v_sale,10000,v_due,(now() at time zone 'America/Sao_Paulo')::date);
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  v_claim:=public.reserve_installment_pix(v_installment);
  reset role;
  if (v_claim->>'amount_cents')::bigint is distinct from v_expected then
    raise exception 'Pix reservation changed the contract amount: %',v_claim;
  end if;
  if exists(select 1 from private.contract_late_rates('4. ATRASO. Multa de 12% e juros de 9% ao mês, proporcionais aos dias.'))
    or exists(select 1 from private.contract_late_rates('Sem descrição de multa'))
    or exists(select 1 from private.contract_late_rates(E'4. ATRASO. Multa de 1% e juros de 0,5% ao mês, proporcionais aos dias.\nSobre a parcela vencida incidem multa de 2% e juros de 1% ao mês, proporcionais aos dias.')) then
    raise exception 'historical rate extraction accepted an invalid or ambiguous clause';
  end if;
end;
$$;
