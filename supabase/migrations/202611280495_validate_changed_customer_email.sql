-- Validate new email destinations on edit while preserving unchanged historical addresses.
create or replace function private.save_customer_registration(p_id uuid,p_store_id uuid,p_data jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  v public.customers;
  v_id uuid;
  v_cpf text:=p_data->>'cpf';
  v_email text:=nullif(trim(p_data->>'email'),'');
  v_name text:=trim(p_data->>'full_name');
begin
  if not private.crm_can_manage(p_store_id) or (p_id is not null and not private.crm_can_customer(p_id)) then raise exception 'customer access denied' using errcode='42501'; end if;
  if jsonb_typeof(p_data)<>'object' or length(coalesce(v_name,'')) not between 2 and 180 or v_name='Titular anonimizado'
    or coalesce(v_cpf,'') !~ '^[0-9]{11}$' or coalesce(p_data->>'phone','') !~ '^[0-9]{10,11}$'
    or (p_id is null and (not private.valid_cpf(v_cpf) or length(v_email)>254 or private.usable_customer_email(v_email) is null))
    or length(coalesce(p_data->>'address_line',''))>180 or length(coalesce(p_data->>'address_number',''))>30
    or length(coalesce(p_data->>'address_complement',''))>100 or length(coalesce(p_data->>'neighborhood',''))>100
    or length(coalesce(p_data->>'city',''))>100 or length(coalesce(p_data->>'occupation',''))>120
    or ((p_data->>'birth_date')::date is not null and ((p_data->>'birth_date')::date<date '1900-01-01' or (p_data->>'birth_date')::date>=(now() at time zone 'America/Sao_Paulo')::date))
    or ((p_data->>'monthly_income_cents')::bigint is not null and (p_data->>'monthly_income_cents')::bigint not between 0 and 99999999999)
    or (p_data->>'postal_code' is not null and p_data->>'postal_code' !~ '^[0-9]{8}$') then
    raise exception 'invalid registration' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_cpf,0));
  if p_id is null then
    if private.crm_contact_locked(v_cpf) and not exists(select 1 from public.customers c where c.cpf=v_cpf
      and regexp_replace(c.phone,'\D','','g')=p_data->>'phone' and lower(trim(c.email))=lower(v_email)) then
      raise exception 'verified contact required' using errcode='55000';
    end if;
    insert into public.customers(store_id,full_name,cpf,phone,email,birth_date,postal_code,address_line,address_number,address_complement,neighborhood,city,state,occupation,monthly_income_cents,created_by)
    values(p_store_id,v_name,v_cpf,p_data->>'phone',v_email,(p_data->>'birth_date')::date,
      p_data->>'postal_code',p_data->>'address_line',p_data->>'address_number',p_data->>'address_complement',p_data->>'neighborhood',
      p_data->>'city',p_data->>'state',p_data->>'occupation',(p_data->>'monthly_income_cents')::bigint,(select auth.uid())) returning id into v_id;
  else
    select * into v from public.customers where id=p_id and store_id=p_store_id and private.crm_can_customer(id) for update;
    if not found then raise exception 'customer not found' using errcode='P0002'; end if;
    if v.full_name='Titular anonimizado' and v.phone='' and coalesce(v.email,'')='' then
      raise exception 'customer already anonymized' using errcode='P04A1';
    end if;
    if v.cpf<>v_cpf then raise exception 'CPF is immutable' using errcode='22023'; end if;
    if v_email is null and nullif(trim(v.email),'') is not null and not private.is_legacy_customer_import_email(v.cpf,v.email) then
      raise exception 'email required for this registration' using errcode='22023';
    end if;
    if private.crm_contact_locked(v.cpf) and (regexp_replace(v.phone,'\D','','g') is distinct from p_data->>'phone'
      or (nullif(lower(trim(v.email)),'') is distinct from lower(v_email) and not (v_email is null and private.is_legacy_customer_import_email(v.cpf,v.email)))) then
      raise exception 'verified contact required' using errcode='55000';
    end if;
    if v_email is distinct from nullif(trim(v.email),'') and (
      coalesce(p_data->'keep_existing_email'='true'::jsonb,false)
      or (v_email is not null and (length(v_email)>254 or private.usable_customer_email(v_email) is null))
    ) then
      raise exception 'invalid new customer email' using errcode='P04A2';
    end if;
    update public.customers set full_name=v_name,phone=p_data->>'phone',email=v_email,
      birth_date=(p_data->>'birth_date')::date,postal_code=p_data->>'postal_code',address_line=p_data->>'address_line',
      address_number=p_data->>'address_number',address_complement=p_data->>'address_complement',neighborhood=p_data->>'neighborhood',
      city=p_data->>'city',state=p_data->>'state',occupation=p_data->>'occupation',monthly_income_cents=(p_data->>'monthly_income_cents')::bigint,
      updated_at=now() where id=p_id returning id into v_id;
  end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(p_store_id,(select auth.uid()),case when p_id is null then 'customer.created' else 'customer.registration_updated' end,jsonb_build_object('customer_id',v_id));
  return v_id;
end;
$$;
