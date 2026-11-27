alter table public.customers alter column email drop not null;

-- The legacy importer used only this literal spelling with the same CPF as the row.
create function private.is_legacy_customer_import_email(p_cpf text,p_email text)
returns boolean language sql immutable set search_path='' as $$
  select coalesce(p_cpf ~ '^[0-9]{11}$' and p_email='sem-email+'||p_cpf||'@cliente.invalid',false)
$$;

create function private.usable_customer_email(p_email text)
returns text language sql immutable strict set search_path='' as $$
  select case when trim(p_email) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
    and trim(p_email) !~* '@cliente[.]invalid$' then trim(p_email) end
$$;
revoke all on function private.is_legacy_customer_import_email(text,text),private.usable_customer_email(text)
  from public,anon,authenticated,service_role;

create or replace function private.guard_customer_identity_contacts()
returns trigger language plpgsql security definer set search_path='' as $$
declare v public.customer_verified_contacts;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.cpf,0));
  if tg_op='UPDATE' then
    if new.cpf is distinct from old.cpf then raise exception 'CPF is immutable' using errcode='22023'; end if;
    if regexp_replace(new.phone,'\D','','g') is not distinct from regexp_replace(old.phone,'\D','','g') and (
      nullif(lower(trim(new.email)),'') is not distinct from nullif(lower(trim(old.email)),'')
      or (new.email is null and private.is_legacy_customer_import_email(old.cpf,old.email))) then return new; end if;
    if ((select private.operator_can('admin')) or (select auth.role())='service_role') and new.full_name='Titular anonimizado' and new.phone='' and new.email='' then return new; end if;
    if not private.crm_contact_locked(new.cpf) then return new; end if;
    select * into v from public.customer_verified_contacts where cpf=new.cpf;
    if (regexp_replace(new.phone,'\D','','g') is distinct from regexp_replace(old.phone,'\D','','g') and (v.phone is null or regexp_replace(new.phone,'\D','','g') is distinct from v.phone))
      or (lower(trim(new.email)) is distinct from lower(trim(old.email)) and (v.email is null or lower(trim(new.email)) is distinct from v.email)) then
      raise exception 'verified contact required' using errcode='55001';
    end if;
  elsif private.crm_contact_locked(new.cpf) and not exists(select 1 from public.customers c where c.cpf=new.cpf
    and regexp_replace(c.phone,'\D','','g')=regexp_replace(new.phone,'\D','','g')
    and lower(trim(c.email)) is not distinct from lower(trim(new.email))) then
    raise exception 'verified contact required' using errcode='55001';
  end if;
  return new;
end;
$$;

create or replace function private.save_customer_registration(p_id uuid,p_store_id uuid,p_data jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare v public.customers; v_id uuid; v_cpf text:=p_data->>'cpf'; v_email text:=nullif(trim(p_data->>'email'),'');
begin
  if not private.crm_can_manage(p_store_id) or (p_id is not null and not private.crm_can_customer(p_id)) then raise exception 'customer access denied' using errcode='42501'; end if;
  if jsonb_typeof(p_data)<>'object' or length(trim(coalesce(p_data->>'full_name',''))) not between 2 and 180
    or coalesce(v_cpf,'') !~ '^[0-9]{11}$' or coalesce(p_data->>'phone','') !~ '^[0-9]{10,11}$'
    or (p_id is null and v_email is null) or length(v_email) not between 3 and 254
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
    values(p_store_id,trim(p_data->>'full_name'),v_cpf,p_data->>'phone',v_email,(p_data->>'birth_date')::date,
      p_data->>'postal_code',p_data->>'address_line',p_data->>'address_number',p_data->>'address_complement',p_data->>'neighborhood',
      p_data->>'city',p_data->>'state',p_data->>'occupation',(p_data->>'monthly_income_cents')::bigint,(select auth.uid())) returning id into v_id;
  else
    select * into v from public.customers where id=p_id and store_id=p_store_id and private.crm_can_customer(id) for update;
    if not found then raise exception 'customer not found' using errcode='P0002'; end if;
    if v.cpf<>v_cpf then raise exception 'CPF is immutable' using errcode='22023'; end if;
    if v_email is null and nullif(trim(v.email),'') is not null and not private.is_legacy_customer_import_email(v.cpf,v.email) then
      raise exception 'email required for this registration' using errcode='22023';
    end if;
    if private.crm_contact_locked(v.cpf) and (regexp_replace(v.phone,'\D','','g') is distinct from p_data->>'phone'
      or (nullif(lower(trim(v.email)),'') is distinct from lower(v_email) and not (v_email is null and private.is_legacy_customer_import_email(v.cpf,v.email)))) then
      raise exception 'verified contact required' using errcode='55000';
    end if;
    update public.customers set full_name=trim(p_data->>'full_name'),phone=p_data->>'phone',email=v_email,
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

create or replace function public.customer_login_contacts(p_cpf text)
returns table(name text,phone text,email text)
language sql stable security definer set search_path='' as $$
  select distinct on(c.phone,private.usable_customer_email(c.email)) c.full_name,c.phone,private.usable_customer_email(c.email)
  from public.customers c
  where c.cpf=regexp_replace(coalesce(p_cpf,''),'\D','','g')
    and exists(select 1 from public.applications a join public.sales s on s.application_id=a.id where a.customer_id=c.id)
  order by c.phone,private.usable_customer_email(c.email),c.id
$$;

create or replace function public.start_customer_contact_change(p_id uuid, p_token text, p_actor uuid, p_channel text, p_value text, p_code_hash text, p_old_code_hash text, p_recovery_token_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cpf text; v public.customers; v_change public.customer_contact_changes; v_old jsonb; v_session text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_channel not in ('phone','email') or p_channel is null or coalesce(p_code_hash,'') !~ '^[0-9a-f]{64}$'
    or (p_channel = 'phone' and coalesce(p_value,'') !~ '^[0-9]{10,11}$')
    or (p_channel = 'email' and (length(coalesce(p_value,'')) not between 3 and 254 or private.usable_customer_email(p_value) is distinct from p_value)) then return jsonb_build_object('status','invalid'); end if;
  if p_actor is not null then
    if coalesce(p_recovery_token_hash,'') !~ '^[0-9a-f]{64}$' then return jsonb_build_object('status','invalid'); end if;
    select * into v_change from public.customer_contact_changes where id = p_id and actor_id = p_actor and status = 'authorized' and expires_at > now();
    if not found or not exists(select 1 from public.user_memberships where user_id = p_actor and active and role = 'operator' and operator_role = 'admin') then return jsonb_build_object('status','denied'); end if;
    v_cpf := v_change.cpf;
  else
    if coalesce(p_token,'') !~ '^[A-Za-z0-9_-]{43}$' or coalesce(p_old_code_hash,'') !~ '^[0-9a-f]{64}$' then return jsonb_build_object('status','denied'); end if;
    v_session := encode(extensions.digest(p_token,'sha256'),'hex');
    select cpf into v_cpf from public.customer_sessions where token_hash = v_session and revoked_at is null and expires_at > now();
    if v_cpf is null then return jsonb_build_object('status','denied'); end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_cpf,0));
  if p_actor is null and private.customer_session_cpf(p_token) is distinct from v_cpf then return jsonb_build_object('status','denied'); end if;
  if p_actor is not null then
    perform 1 from public.customer_contact_changes where id = p_id and actor_id = p_actor and status = 'authorized' and expires_at > now() for update;
    if not found then return jsonb_build_object('status','denied'); end if;
  end if;
  select * into v from public.customers where cpf = v_cpf order by created_at desc, id limit 1;
  if not found then return jsonb_build_object('status','denied'); end if;
  if exists(select 1 from public.customer_contact_changes where cpf = v_cpf and prepared_at > now() - interval '1 minute') then return jsonb_build_object('status','cooldown'); end if;
  -- A provider timeout may have delivered a code. Cancellation never resets its resend hold.
  if exists(select 1 from public.customer_contact_changes where cpf = v_cpf and prepared_at is not null and delivery <> 'accepted' and expires_at > now()) then return jsonb_build_object('status','unresolved'); end if;
  if (select count(*) from public.customer_contact_changes where cpf = v_cpf and prepared_at > now() - interval '1 hour') >= 3 then return jsonb_build_object('status','too_many'); end if;
  select coalesce(jsonb_agg(x.item), '[]'::jsonb) into v_old from (
    select distinct jsonb_build_object('phone',regexp_replace(c.phone,'\D','','g'),'email',lower(private.usable_customer_email(c.email))) item from public.customers c where c.cpf = v_cpf
  ) x;
  if not exists(select 1 from public.customers c where c.cpf = v_cpf and case when p_channel = 'phone' then regexp_replace(c.phone,'\D','','g') else lower(trim(c.email)) end is distinct from p_value) then return jsonb_build_object('status','unchanged'); end if;
  if p_actor is null and not exists(select 1 from public.customers c where c.cpf = v_cpf and
    case when p_channel = 'phone' then regexp_replace(c.phone,'\D','','g') ~ '^[0-9]{10,11}$' else private.usable_customer_email(c.email) is not null end) then return jsonb_build_object('status','recovery_required'); end if;
  update public.customer_contact_changes set status = 'cancelled', finished_at = now() where cpf = v_cpf and status = 'active';
  if p_actor is null then
    insert into public.customer_contact_changes(id,cpf,customer_id,session_hash,channel,new_value,code_hash,old_code_hash,old_contacts,status,prepared_at,expires_at)
      values(p_id,v_cpf,v.id,v_session,p_channel,p_value,p_code_hash,p_old_code_hash,v_old,'active',now(),now() + interval '10 minutes');
  else
    update public.customer_contact_changes set channel = p_channel,new_value = p_value,code_hash = p_code_hash,recovery_token_hash = p_recovery_token_hash,old_contacts = v_old,status = 'active',prepared_at = now(),expires_at = now() + interval '10 minutes'
      where id = p_id and actor_id = p_actor and status = 'authorized' and expires_at > now();
    if not found then return jsonb_build_object('status','denied'); end if;
  end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v.store_id,p_actor,'customer.contact_change_started',jsonb_build_object('change_id',p_id,'customer_id',v.id,'channel',p_channel,'session_id',
      (select id from public.customer_sessions where token_hash = v_session)));
  return jsonb_build_object('status','ok','id',p_id,'channel',p_channel,'new_value',p_value,'old_contacts',v_old,'expires_at',now() + interval '10 minutes','requires_old',p_actor is null);
end; $$;

create or replace function public.operator_invalid_contacts()
returns table(customer_id uuid,cpf text,full_name text,phone text,email text,store_name text,problems text[])
language plpgsql stable security definer set search_path='' as $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode='42501'; end if;
  return query
    select c.id,c.cpf,c.full_name,c.phone,c.email,s.name,p.problems
    from public.customers c join public.stores s on s.id=c.store_id
    cross join lateral (select regexp_replace(c.phone,'\D','','g') as digits) f
    cross join lateral (select array_remove(array[
      case when length(f.digits) not between 10 and 11 then 'telefone' end,
      case when length(f.digits)=11 and substr(f.digits,3,1)<>'9' then 'celular' end,
      case when private.usable_customer_email(c.email) is null then 'email' end],null) as problems) p
    where s.slug not like 'loja-teste-qa-%' and cardinality(p.problems)>0
    order by c.full_name,c.id limit 500;
end;
$$;
