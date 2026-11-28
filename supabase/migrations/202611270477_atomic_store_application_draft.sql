create function public.save_store_application_draft(
  p_request_key uuid,p_customer jsonb,p_application jsonb,p_expenses jsonb,
  p_existing_application_id uuid default null,p_expected_status text default null
)
returns uuid language plpgsql security invoker set search_path='' as $$
declare
  v_store uuid:=(select private.current_store_id());
  v_actor uuid:=(select auth.uid());
  v_customer public.customers;
  v_application public.applications;
  v_customer_id uuid;
  v_application_id uuid;
begin
  if v_store is null or v_actor is null or not ((select private.store_can('propostas_ler'))
    and (select private.store_can('clientes_ler'))) then
    raise exception 'store access required' using errcode='42501';
  end if;

  if p_existing_application_id is null then
    if not (select private.store_can('propostas_criar')) then
      raise exception 'draft creation access required' using errcode='42501';
    end if;
  else
    if p_expected_status not in ('draft','needs_information') or p_expected_status is null then
      raise exception 'application is not editable' using errcode='P0S01';
    end if;
    select id into v_application_id
    from public.applications
    where id=p_existing_application_id and store_id=v_store and request_key=p_request_key and status=p_expected_status
    for update;
    if not found then raise exception 'application changed' using errcode='P0S01'; end if;
  end if;

  v_customer:=jsonb_populate_record(null::public.customers,p_customer);
  v_application:=jsonb_populate_record(null::public.applications,p_application);

  select id into v_customer_id from public.customers where store_id=v_store and cpf=v_customer.cpf;
  if v_customer_id is null then
    begin
      insert into public.customers(store_id,created_by,cpf,full_name,birth_date,phone,email,postal_code,address_line,
        address_number,address_complement,neighborhood,city,state,occupation,monthly_income_cents)
      values(v_store,v_actor,v_customer.cpf,v_customer.full_name,v_customer.birth_date,v_customer.phone,
        v_customer.email,v_customer.postal_code,v_customer.address_line,v_customer.address_number,v_customer.address_complement,
        v_customer.neighborhood,v_customer.city,v_customer.state,v_customer.occupation,v_customer.monthly_income_cents)
      returning id into v_customer_id;
    exception when unique_violation then
      raise exception 'customer already exists' using errcode='P0S02';
    end;
  elsif (select private.store_can('clientes_editar')) then
    begin
      update public.customers c set
        full_name=v_customer.full_name,birth_date=v_customer.birth_date,phone=v_customer.phone,email=v_customer.email,
        postal_code=v_customer.postal_code,address_line=v_customer.address_line,address_number=v_customer.address_number,
        address_complement=v_customer.address_complement,neighborhood=v_customer.neighborhood,city=v_customer.city,state=v_customer.state,
        occupation=case when p_customer ? 'occupation' then v_customer.occupation else c.occupation end,
        monthly_income_cents=case when p_customer ? 'monthly_income_cents' then v_customer.monthly_income_cents else c.monthly_income_cents end,
        updated_at=now()
      where c.id=v_customer_id and c.store_id=v_store;
    exception when sqlstate '55000' then
      raise exception 'customer edit blocked by open credit request' using errcode='P0S04';
    end;
  end if;

  if p_existing_application_id is null then
    insert into public.applications(store_id,created_by,request_key,customer_id,buyer_company,product_id,variant_id,
      proposed_sale_amount_cents,proposed_cash_price_cents,proposed_entry_cents,proposed_installment_count,
      proposed_installment_cents,proposed_payment_frequency,proposed_first_due_on,sale_description,customer_waiting,consent_at)
    values(v_store,v_actor,p_request_key,v_customer_id,v_application.buyer_company,v_application.product_id,v_application.variant_id,
      v_application.proposed_sale_amount_cents,v_application.proposed_cash_price_cents,v_application.proposed_entry_cents,
      v_application.proposed_installment_count,v_application.proposed_installment_cents,v_application.proposed_payment_frequency,
      v_application.proposed_first_due_on,v_application.sale_description,v_application.customer_waiting,now())
    returning id into v_application_id;
  else
    update public.applications set
      customer_id=v_customer_id,buyer_company=v_application.buyer_company,product_id=v_application.product_id,variant_id=v_application.variant_id,
      proposed_sale_amount_cents=v_application.proposed_sale_amount_cents,proposed_cash_price_cents=v_application.proposed_cash_price_cents,
      proposed_entry_cents=v_application.proposed_entry_cents,proposed_installment_count=v_application.proposed_installment_count,
      proposed_installment_cents=v_application.proposed_installment_cents,proposed_payment_frequency=v_application.proposed_payment_frequency,
      proposed_first_due_on=v_application.proposed_first_due_on,sale_description=v_application.sale_description,
      customer_waiting=v_application.customer_waiting,consent_at=now(),updated_at=now()
    where id=v_application_id and store_id=v_store and status=p_expected_status;
    if not found then raise exception 'application changed' using errcode='P0S01'; end if;
  end if;

  begin
    perform public.save_declared_expenses(v_application_id,p_expenses);
  exception when invalid_parameter_value or integrity_constraint_violation then
    raise exception 'invalid application expenses' using errcode='P0S03';
  end;
  return v_application_id;
end;
$$;
revoke all on function public.save_store_application_draft(uuid,jsonb,jsonb,jsonb,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.save_store_application_draft(uuid,jsonb,jsonb,jsonb,uuid,text) to authenticated;
