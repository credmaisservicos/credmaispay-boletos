CREATE OR REPLACE FUNCTION private.plan_store_company_contact_import(p_store uuid, p_fields jsonb) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_cnpj text := upper(regexp_replace(coalesce(p_fields->>'cnpj',''), '[^0-9A-Za-z]', '', 'g'));
  v_name text := nullif(trim(p_fields->>'name'), '');
  v_phone text := nullif(regexp_replace(coalesce(p_fields->>'phone',''), '\D', '', 'g'), '');
  v_email text := nullif(lower(trim(p_fields->>'email')), '');
  v_existing public.store_company_contacts;
begin
  if jsonb_typeof(p_fields) is distinct from 'object' then return jsonb_build_object('error','invalid_fields'); end if;
  if p_fields - array['line','name','cnpj','phone','email'] <> '{}'::jsonb then
    return jsonb_build_object('error','unsupported_fields');
  end if;
  if exists(select 1 from jsonb_each(p_fields) f where
      (f.key='line' and jsonb_typeof(f.value)<>'number')
      or (f.key<>'line' and jsonb_typeof(f.value) not in ('string','null')))
    or (p_fields ? 'line' and coalesce(p_fields->>'line','') !~ '^[1-9][0-9]{0,7}$') then
    return jsonb_build_object('error','invalid_fields');
  end if;
  if v_name is null or length(v_name) not between 2 and 180 then return jsonb_build_object('error','invalid_name'); end if;
  if not private.valid_cnpj(v_cnpj) then return jsonb_build_object('error','invalid_cnpj'); end if;
  if v_phone is not null and v_phone !~ '^[0-9]{10,11}$' then return jsonb_build_object('error','invalid_phone'); end if;
  if v_email is not null and (length(v_email)>254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') then
    return jsonb_build_object('error','invalid_email');
  end if;

  select * into v_existing from public.store_company_contacts where store_id=p_store and cnpj=v_cnpj;
  if not found then return jsonb_build_object('action','create','cnpj',v_cnpj,'name',v_name,'phone',v_phone,'email',v_email); end if;
  if not (select private.store_sees_all()) and v_existing.created_by is distinct from (select auth.uid()) then
    return jsonb_build_object('action','skip');
  end if;
  return jsonb_build_object(
    'action',case when (nullif(v_existing.phone,'') is null and v_phone is not null)
      or (nullif(v_existing.email,'') is null and v_email is not null) then 'update' else 'skip' end,
    'cnpj',v_cnpj,'name',v_existing.name,
    'phone',coalesce(nullif(v_existing.phone,''),v_phone),
    'email',coalesce(nullif(v_existing.email,''),v_email));
end;
$_$;
