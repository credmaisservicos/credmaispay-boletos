create table public.store_company_contacts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  cnpj text not null check (private.valid_cnpj(cnpj)),
  name text not null check (length(trim(name)) between 2 and 180),
  phone text check (phone is null or phone ~ '^[0-9]{10,11}$'),
  email text check (email is null or (length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')),
  created_by uuid not null references auth.users(id),
  updated_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, cnpj)
);

create index store_company_contacts_name_idx on public.store_company_contacts(store_id, lower(name), id);

alter table public.store_company_contacts enable row level security;
revoke all on public.store_company_contacts from public, anon, authenticated;
grant select on public.store_company_contacts to authenticated;

create policy store_company_contacts_read on public.store_company_contacts for select to authenticated
  using (store_id = (select private.current_store_id()) and (select private.store_can('clientes_ler'))
    and ((select private.store_sees_all()) or created_by = (select auth.uid())));
create function private.plan_store_company_contact_import(p_store uuid, p_fields jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
$$;

create function public.preview_store_company_contact_import(p_rows jsonb, p_basis_confirmed boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_rows jsonb;
  v_total integer;
  v_rejected integer;
begin
  if auth.uid() is null or v_store is null or not (select private.store_can('clientes_importar')) then
    raise exception 'company import access required' using errcode='42501';
  end if;
  if p_basis_confirmed is distinct from true then raise exception 'store declaration required' using errcode='22023'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'invalid company import batch' using errcode='22023'; end if;
  if jsonb_array_length(p_rows) not between 1 and 500 or octet_length(p_rows::text)>262144 then
    raise exception 'invalid company import batch' using errcode='22023';
  end if;

  with source as materialized (
    select value fields, ordinality::integer row_number,
      upper(regexp_replace(coalesce(value->>'cnpj',''), '[^0-9A-Za-z]', '', 'g')) normalized_cnpj
    from jsonb_array_elements(p_rows) with ordinality
  ), planned as materialized (
    select s.*, private.plan_store_company_contact_import(v_store,s.fields) plan,
      count(*) over(partition by normalized_cnpj) duplicate_count
    from source s
  ), final as (
    select row_number,
      jsonb_build_object(
        'line',case when fields->>'line' ~ '^[1-9][0-9]{0,7}$' then (fields->>'line')::integer else row_number end,
        'name',coalesce(plan->>'name',fields->>'name'),
        'cnpj',coalesce(plan->>'cnpj',normalized_cnpj),
        'action',case when duplicate_count>1 or plan ? 'error' then null else plan->>'action' end,
        'error',case when duplicate_count>1 and normalized_cnpj<>'' then 'duplicate_cnpj' else plan->>'error' end,
        'phone',plan->>'phone','email',plan->>'email') preview_row
    from planned
  )
  select count(*)::integer,
    count(*) filter(where preview_row->>'error' is not null)::integer,
    jsonb_agg(preview_row order by row_number)
    into v_total,v_rejected,v_rows from final;
  return jsonb_build_object('total',v_total,'rejected',v_rejected,'rows',coalesce(v_rows,'[]'::jsonb));
end;
$$;

create function public.apply_store_company_contact_import(p_rows jsonb, p_basis_confirmed boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_actor uuid := auth.uid();
  v_fields jsonb;
  v_plan jsonb;
  v_cnpj text;
  v_phone text;
  v_email text;
  v_action text;
  v_duplicate boolean;
  v_count integer;
  v_created integer := 0;
  v_updated integer := 0;
  v_skipped integer := 0;
  v_rejected integer := 0;
  v_inserted integer;
begin
  if v_actor is null or v_store is null or not (select private.store_can('clientes_importar')) then
    raise exception 'company import access required' using errcode='42501';
  end if;
  if p_basis_confirmed is distinct from true then raise exception 'store declaration required' using errcode='22023'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'invalid company import batch' using errcode='22023'; end if;
  if jsonb_array_length(p_rows) not between 1 and 500 or octet_length(p_rows::text)>262144 then
    raise exception 'invalid company import batch' using errcode='22023';
  end if;

  for v_fields in select value from jsonb_array_elements(p_rows) with ordinality order by ordinality loop
    v_plan := private.plan_store_company_contact_import(v_store,v_fields);
    v_cnpj := coalesce(v_plan->>'cnpj',upper(regexp_replace(coalesce(v_fields->>'cnpj',''), '[^0-9A-Za-z]', '', 'g')));
    select count(*)>1 into v_duplicate from jsonb_array_elements(p_rows) x
      where upper(regexp_replace(coalesce(x.value->>'cnpj',''), '[^0-9A-Za-z]', '', 'g'))=v_cnpj and v_cnpj<>'';
    if v_duplicate or v_plan ? 'error' then
      v_rejected := v_rejected+1;
      continue;
    end if;
    v_action := v_plan->>'action';
    v_phone := nullif(v_plan->>'phone','');
    v_email := nullif(v_plan->>'email','');
    if v_action='create' then
      insert into public.store_company_contacts(store_id,cnpj,name,phone,email,created_by,updated_by)
      values(v_store,v_cnpj,v_plan->>'name',v_phone,v_email,v_actor,v_actor)
      on conflict(store_id,cnpj) do nothing;
      get diagnostics v_inserted=row_count;
      if v_inserted=1 then v_created := v_created+1;
      else
        update public.store_company_contacts set
          phone=coalesce(nullif(phone,''),v_phone), email=coalesce(nullif(email,''),v_email),
          updated_by=v_actor, updated_at=now()
        where store_id=v_store and cnpj=v_cnpj
          and ((select private.store_sees_all()) or created_by=v_actor)
          and ((nullif(phone,'') is null and v_phone is not null) or (nullif(email,'') is null and v_email is not null));
        get diagnostics v_count=row_count;
        if v_count>0 then v_updated := v_updated+1; else v_skipped := v_skipped+1; end if;
      end if;
    elsif v_action='update' then
      update public.store_company_contacts set
        phone=coalesce(nullif(phone,''),v_phone), email=coalesce(nullif(email,''),v_email),
        updated_by=v_actor, updated_at=now()
      where store_id=v_store and cnpj=v_cnpj
        and ((select private.store_sees_all()) or created_by=v_actor)
        and ((nullif(phone,'') is null and v_phone is not null) or (nullif(email,'') is null and v_email is not null));
      get diagnostics v_count=row_count;
      if v_count>0 then v_updated := v_updated+1; else v_skipped := v_skipped+1; end if;
    else v_skipped := v_skipped+1;
    end if;
  end loop;

  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,v_actor,'import.company_contacts_applied',jsonb_build_object(
    'total',jsonb_array_length(p_rows),'created',v_created,'updated',v_updated,'skipped',v_skipped,
    'rejected',v_rejected,'legal_basis_code','declared_by_store'));
  return jsonb_build_object('total',jsonb_array_length(p_rows),'created',v_created,'updated',v_updated,
    'skipped',v_skipped,'rejected',v_rejected);
end;
$$;

revoke all on function private.plan_store_company_contact_import(uuid,jsonb),
  public.preview_store_company_contact_import(jsonb,boolean),
  public.apply_store_company_contact_import(jsonb,boolean) from public,anon,authenticated,service_role;
grant execute on function public.preview_store_company_contact_import(jsonb,boolean),
  public.apply_store_company_contact_import(jsonb,boolean) to authenticated;
