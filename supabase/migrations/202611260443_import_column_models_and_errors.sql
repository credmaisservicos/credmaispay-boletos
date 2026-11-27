create table public.import_column_models (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  kind text not null check(kind in('customers','products')),
  name text not null check(length(name) between 2 and 60),
  columns jsonb not null check(jsonb_typeof(columns)='object' and octet_length(columns::text)<=12000),
  created_by uuid not null references auth.users(id),
  updated_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index import_column_models_name_key on public.import_column_models(store_id,kind,lower(name));
alter table public.import_column_models enable row level security;
revoke all on public.import_column_models from public,anon,authenticated,service_role;
grant select on public.import_column_models to authenticated;
create policy import_column_models_unit_read on public.import_column_models for select to authenticated using (
  store_id=(select private.current_store_id()) and (
    kind='customers' and (select private.store_can('clientes_importar'))
    or kind='products' and (select private.store_can('produtos_importar'))
  )
);

create function public.save_store_import_column_model(p_kind text,p_name text,p_columns jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_id uuid; v_name text:=trim(p_name);
  v_allowed text[]; v_keys integer; v_targets integer;
begin
  if p_kind is null or p_kind not in('customers','products') then raise exception 'invalid import kind' using errcode='22023'; end if;
  if v_actor is null or v_store is null or not private.store_can(case when p_kind='customers' then 'clientes_importar' else 'produtos_importar' end) then
    raise exception 'import model access required' using errcode='42501';
  end if;
  if v_name is null or length(v_name) not between 2 and 60 or v_name ~ '[[:cntrl:]]'
    or jsonb_typeof(p_columns) is distinct from 'object' or octet_length(p_columns::text)>12000 then
    raise exception 'invalid import model' using errcode='22023';
  end if;
  v_allowed:=case when p_kind='customers' then array['cpf','full_name','phone','email','birth_date','postal_code','address_line',
      'address_number','address_complement','neighborhood','city','state','occupation','monthly_income_cents','person_type','cnpj']
    else array['name','brand','sku','barcode','description','price_cents','cost_cents'] end;
  select count(*), count(distinct c.value) filter(where c.value<>'' ) into v_keys,v_targets from jsonb_each_text(p_columns) c;
  if v_keys not between 1 and 64 or v_targets=0
    or exists(select 1 from jsonb_each(p_columns) c where c.key !~ '^[a-z0-9]{1,80}$' or jsonb_typeof(c.value)<>'string')
    or exists(select 1 from jsonb_each_text(p_columns) c where c.value<>'' and not (c.value=any(v_allowed)))
    or v_targets<>(select count(*) from jsonb_each_text(p_columns) c where c.value<>'') then
    raise exception 'invalid import columns' using errcode='22023';
  end if;
  insert into public.import_column_models(store_id,kind,name,columns,created_by,updated_by)
  values(v_store,p_kind,v_name,p_columns,v_actor,v_actor)
  on conflict(store_id,kind,lower(name)) do update set name=excluded.name,columns=excluded.columns,updated_by=v_actor,updated_at=now()
  returning id into v_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,v_actor,'import.column_model_saved',jsonb_build_object('model_id',v_id,'kind',p_kind,'mapped_fields',v_targets));
  return v_id;
end;
$$;

-- This operation releases only positions and validation codes. Raw cells and normalized values stay in RLS staging.
create function public.export_store_import_errors(p_job_id uuid)
returns table(row_number integer, source_line integer, error_codes text[])
language plpgsql security definer set search_path='' as $$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_job public.import_jobs; v_count integer;
begin
  if v_actor is null or v_store is null then raise exception 'store import access required' using errcode='42501'; end if;
  select j.* into v_job from public.import_jobs j where j.id=p_job_id and j.store_id=v_store and (
    j.kind='customers' and j.created_by=v_actor and (select private.store_can('clientes_importar'))
    or j.kind='products' and (select private.store_can('produtos_importar'))
  );
  if not found then raise exception 'import batch unavailable' using errcode='42501'; end if;

  perform 1 from public.import_rows r where r.job_id=v_job.id and r.store_id=v_store
    and r.created_at>statement_timestamp()-interval '720 hours' order by r.row_number for share;
  get diagnostics v_count=row_count;
  if v_count<>v_job.total_rows then raise exception 'import report expired' using errcode='P0D05'; end if;

  return query select r.row_number,case when (r.fields->>'line') ~ '^[1-9][0-9]{0,6}$' then (r.fields->>'line')::integer
      when v_job.origin='json' then r.row_number end,r.error_codes
  from public.import_rows r where r.job_id=v_job.id and r.store_id=v_store and r.status='rejected' order by r.row_number;
  get diagnostics v_count=row_count;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,v_actor,'data.exported',jsonb_build_object('scope','loja/importacoes/erros','job_id',v_job.id,'kind',v_job.kind,'row_count',v_count));
end;
$$;

revoke all on function public.save_store_import_column_model(text,text,jsonb),public.export_store_import_errors(uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.save_store_import_column_model(text,text,jsonb),public.export_store_import_errors(uuid) to authenticated;
