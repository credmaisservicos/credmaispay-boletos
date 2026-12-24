CREATE OR REPLACE FUNCTION private.plan_store_customer_import_for_actor(p_store uuid, p_fields jsonb, p_mode text, p_actor uuid, p_can_read boolean, p_sees_all boolean) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $_$
declare
  v_cpf text:=regexp_replace(coalesce(p_fields->>'cpf',''),'\D','','g');
  v_name text:=nullif(trim(p_fields->>'full_name'),'');
  v_phone text:=nullif(regexp_replace(coalesce(p_fields->>'phone',''),'\D','','g'),'');
  v_email text:=nullif(trim(p_fields->>'email'),'');
  v_birth text:=nullif(trim(p_fields->>'birth_date'),'');
  v_postal text:=nullif(regexp_replace(coalesce(p_fields->>'postal_code',''),'\D','','g'),'');
  v_state text:=nullif(upper(trim(p_fields->>'state')),'');
  v_income text:=p_fields->>'monthly_income_cents';
  v_date date;
  v_customer public.customers;
  v_previous jsonb;
  v_next jsonb;
begin
  if coalesce(nullif(p_fields->>'person_type',''),'pf')<>'pf' then return '{"error":"pf_only"}'; end if;
  if p_fields-array['line','person_type','cpf','full_name','phone','email','birth_date','postal_code','address_line',
    'address_number','address_complement','neighborhood','city','state','occupation','monthly_income_cents']<>'{}'::jsonb then
    return '{"error":"unsupported_fields"}';
  end if;
  if not private.valid_cpf(v_cpf) then return '{"error":"invalid_cpf"}'; end if;
  if exists(select 1 from jsonb_each(p_fields) f where jsonb_typeof(f.value)<>'null' and jsonb_typeof(f.value)<>
      case when f.key in('line','monthly_income_cents') then 'number' else 'string' end)
    or (v_name is not null and length(v_name) not between 2 and 180) or v_name='Titular anonimizado' or v_phone !~ '^[0-9]{10,11}$'
    or (v_email is not null and (length(v_email)>254 or private.usable_customer_email(v_email) is null))
    or v_postal !~ '^[0-9]{8}$' or v_state !~ '^[A-Z]{2}$' or v_income !~ '^(0|[1-9][0-9]{0,10})$'
    or length(trim(p_fields->>'address_line'))>180 or length(trim(p_fields->>'address_number'))>30
    or length(trim(p_fields->>'address_complement'))>100 or length(trim(p_fields->>'neighborhood'))>100
    or length(trim(p_fields->>'city'))>100 or length(trim(p_fields->>'occupation'))>120 then
    return '{"error":"invalid_fields"}';
  end if;
  if v_birth is not null then
    if v_birth ~ '^[0-9]{2}/[0-9]{2}/[0-9]{4}$' then v_birth:=substr(v_birth,7,4)||'-'||substr(v_birth,4,2)||'-'||left(v_birth,2); end if;
    if v_birth !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return '{"error":"invalid_birth_date"}'; end if;
    begin v_date:=v_birth::date; exception when datetime_field_overflow then return '{"error":"invalid_birth_date"}'; end;
    if v_date<date '1900-01-01' or v_date>=(now() at time zone 'America/Sao_Paulo')::date then return '{"error":"invalid_birth_date"}'; end if;
  end if;
  v_next:=jsonb_build_object('cpf',v_cpf,'full_name',v_name,'phone',v_phone,'email',v_email,'birth_date',v_date,
    'postal_code',v_postal,'address_line',nullif(trim(p_fields->>'address_line'),''),'address_number',nullif(trim(p_fields->>'address_number'),''),
    'address_complement',nullif(trim(p_fields->>'address_complement'),''),'neighborhood',nullif(trim(p_fields->>'neighborhood'),''),
    'city',nullif(trim(p_fields->>'city'),''),'state',v_state,'occupation',nullif(trim(p_fields->>'occupation'),''),'monthly_income_cents',v_income::bigint);
  select * into v_customer from public.customers where store_id=p_store and cpf=v_cpf;
  if not found then
    if v_name is null or v_phone is null then return '{"error":"missing_new_customer_fields"}'; end if;
    if private.crm_contact_locked(v_cpf) and not exists(select 1 from public.customers c where c.cpf=v_cpf
      and regexp_replace(c.phone,'\D','','g')=v_phone and lower(trim(c.email)) is not distinct from lower(v_email)) then
      return '{"error":"contact_verification_required"}';
    end if;
    return jsonb_build_object('action','create','next',v_next);
  end if;

  if v_customer.archived_at is not null or v_customer.full_name='Titular anonimizado' or not p_can_read
    or not (p_sees_all or v_customer.created_by=p_actor
      or exists(select 1 from public.applications a where a.customer_id=v_customer.id and a.store_id=p_store and a.created_by=p_actor)) then
    return '{"error":"record_unavailable"}';
  end if;
  select jsonb_object_agg(f.key, to_jsonb(v_customer)->f.key) into v_previous from jsonb_each(v_next) f;
  select jsonb_object_agg(f.key,case when f.value='null'::jsonb
      or (p_mode='fill_missing' and v_previous->f.key<>'null'::jsonb and nullif(trim(v_previous->>f.key),'') is not null
        and not (f.key='email' and private.is_legacy_customer_import_email(v_cpf,v_customer.email)))
    then v_previous->f.key else f.value end) into v_next from jsonb_each(v_next) f;
  if private.crm_contact_locked(v_cpf) and (
    regexp_replace(v_customer.phone,'\D','','g') is distinct from regexp_replace(v_next->>'phone','\D','','g')
    or lower(trim(v_customer.email)) is distinct from lower(trim(v_next->>'email'))
  ) then return '{"error":"contact_verification_required"}'; end if;
  return jsonb_build_object('action',case when v_next=v_previous then 'skip' else 'update' end,'target_id',v_customer.id,'before',v_previous,'next',v_next);
end;
$_$;
