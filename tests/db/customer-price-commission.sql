do $$
declare
  v_store uuid:=gen_random_uuid(); v_owner uuid:=gen_random_uuid(); v_operator uuid:=gen_random_uuid();
  v_customer uuid:=gen_random_uuid(); v_app uuid:=gen_random_uuid(); v_sale uuid;
  v_due date:=(now() at time zone 'America/Sao_Paulo')::date+30;
  v_body text; v_hash text;
  v_link_token text:=repeat('L',43); v_customer_token text:=repeat('C',43);
begin
  update public.platform_settings set commission_rate_bps=500 where singleton;
  insert into auth.users(id,email) values(v_owner,v_owner||'@example.invalid'),(v_operator,v_operator||'@example.invalid');
  insert into public.stores(id,name,slug,billing_start_on) values(v_store,'Loja QA','commission-price-'||v_store,v_due);
  insert into public.user_memberships(user_id,role,store_id) values(v_owner,'store_admin',v_store);
  insert into public.user_memberships(user_id,role,operator_role) values(v_operator,'operator','admin');
  insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values(v_customer,v_store,'Cliente QA','19100000146','','',v_owner);
  begin
    insert into public.applications(id,request_key,store_id,customer_id,proposed_cash_price_cents,proposed_sale_amount_cents,
      proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
    values(v_app,gen_random_uuid(),v_store,v_customer,100000,105000,1,105000,v_due,v_owner,now());
    raise exception 'a unit outside the pilot could include the commission';
  exception when sqlstate 'P0C01' then null; end;
  insert into private.store_commission_price_eligibility(store_id) values(v_store);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  insert into public.applications(id,request_key,store_id,customer_id,proposed_cash_price_cents,proposed_sale_amount_cents,
    proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
  values(v_app,gen_random_uuid(),v_store,v_customer,100000,105000,1,105000,v_due,v_owner,now());
  begin
    update public.applications set proposed_sale_amount_cents=110000 where id=v_app;
    raise exception 'a store could supply a different commission for the same cash price';
  exception when sqlstate 'P0C01' then null; end;
  if public.store_commission_in_price_available() is not true then raise exception 'the active unit did not see its capability'; end if;
  perform set_config('request.headers',jsonb_build_object('x-active-store',gen_random_uuid())::text,true);
  if public.store_commission_in_price_available() is not false then raise exception 'an unlinked unit could use the capability'; end if;
  perform set_config('request.headers','{}',true);
  reset role;
  update public.platform_settings set commission_rate_bps=700 where singleton;
  update public.applications set status='approved' where id=v_app;
  begin
    update public.applications set proposed_cash_price_cents=99000 where id=v_app;
    raise exception 'the submitted price was changed';
  exception when sqlstate 'P0C01' then null; end;
  begin
    insert into public.application_decisions(store_id,application_id,operator_id,action,approved_sale_amount_cents,approved_entry_cents,
      approved_installment_count,approved_installment_cents,approved_addon_rate_bps,approved_total_installments_cents,approved_payment_frequency,valid_until)
    values(v_store,v_app,v_operator,'approved',104000,0,1,104000,0,104000,'monthly',v_due);
    raise exception 'the approval could change the price';
  exception when sqlstate 'P0C01' then null; end;
  insert into public.application_decisions(store_id,application_id,operator_id,action,approved_sale_amount_cents,approved_entry_cents,
    approved_installment_count,approved_installment_cents,approved_addon_rate_bps,approved_total_installments_cents,approved_payment_frequency,valid_until)
  values(v_store,v_app,v_operator,'approved',105000,0,1,105000,0,105000,'monthly',v_due);
  set local role authenticated;
  v_sale:=public.complete_sale(v_app,v_due);
  reset role;
  set constraints all immediate;
  if not exists(select 1 from public.sales where id=v_sale and sale_amount_cents=105000 and cash_price_cents=100000
    and commission_cents=5000 and commission_rate_bps=500) then raise exception 'the sale did not preserve the pricing terms'; end if;
  if private.cet_annual_rate(v_sale)<=0 then raise exception 'the disclosed total cost ignored the price difference'; end if;
  select body,body_sha256 into v_body,v_hash from public.sale_contracts where sale_id=v_sale;
  if position('Comissão incluída no preço a prazo' in v_body)=0 or position(private.brl(5000) in v_body)=0
    or position('Preço à vista da compra: '||private.brl(100000) in v_body)=0 then raise exception 'the customer contract did not disclose both prices'; end if;
  if public.portal_contract(v_link_token) is not null or public.customer_contract(v_customer_token,v_sale) is not null then
    raise exception 'a sale price was exposed without access to its contract';
  end if;
  insert into public.customer_portal_links(store_id,sale_id,token_hash,expires_at)
    values(v_store,v_sale,encode(extensions.digest(v_link_token,'sha256'),'hex'),now()+interval '1 hour');
  insert into public.customer_sessions(cpf,token_hash)
    values('19100000146',encode(extensions.digest(v_customer_token,'sha256'),'hex'));
  if (public.portal_contract(v_link_token)->>'cash_price_cents') is distinct from '100000'
    or (public.customer_contract(v_customer_token,v_sale)->>'cash_price_cents') is distinct from '100000' then
    raise exception 'the same price must be disclosed in both acceptance channels';
  end if;
  update public.sale_contracts set status='accepted',accepted_at=now(),accepted_name='Cliente QA',accepted_sha256=v_hash,
    accepted_pdf_sha256=repeat('a',64),accepted_pdf_path=v_sale||'/'||gen_random_uuid()||'.pdf',accepted_channel='customer_session'
  where sale_id=v_sale;
  if not exists(select 1 from public.store_payouts where sale_id=v_sale and source='advance' and amount_cents=100000
    and commission_cents=5000) then raise exception 'the advance did not cover the original product price'; end if;
end;
$$;
