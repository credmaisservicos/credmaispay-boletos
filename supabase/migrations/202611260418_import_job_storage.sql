create table public.import_jobs (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  kind text not null check(kind in ('customers','products')),
  origin text not null check(origin in ('spreadsheet','json','api','nfe','connector')),
  mode text not null default 'fill_missing' check(mode in ('fill_missing','overwrite')),
  status text not null default 'staged' check(status in ('staged','running','completed','failed')),
  total_rows integer not null default 0 check(total_rows>=0),
  created_rows integer not null default 0 check(created_rows>=0),
  updated_rows integer not null default 0 check(updated_rows>=0),
  skipped_rows integer not null default 0 check(skipped_rows>=0),
  rejected_rows integer not null default 0 check(rejected_rows>=0),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  legal_basis_code text check(legal_basis_code ~ '^[a-z][a-z0-9_]{1,63}$'),
  legal_basis_confirmed_at timestamptz,
  unique(id,store_id),
  check (created_rows::bigint+updated_rows+skipped_rows+rejected_rows<=total_rows),
  check ((kind='customers')=(legal_basis_code is not null) and (kind='customers')=(legal_basis_confirmed_at is not null)),
  check (legal_basis_confirmed_at<=created_at)
);

create table public.import_rows (
  job_id uuid not null,
  store_id uuid not null,
  row_number integer not null check(row_number>0),
  fields jsonb not null check(jsonb_typeof(fields)='object' and octet_length(fields::text)<=65536),
  normalized_fields jsonb check(jsonb_typeof(normalized_fields)='object' and octet_length(normalized_fields::text)<=65536),
  proposed_action text check(proposed_action in ('create','update','skip')),
  status text not null default 'staged' check(status in ('staged','applied','skipped','rejected')),
  error_codes text[] not null default '{}' check(coalesce(array_ndims(error_codes),1)=1 and cardinality(error_codes)<=64 and array_position(error_codes,null) is null
    and (cardinality(error_codes)=0 or array_to_string(error_codes,',') ~ '^[a-z][a-z0-9_]{1,63}(,[a-z][a-z0-9_]{1,63})*$')),
  created_at timestamptz not null default now(),
  primary key(job_id,row_number),
  foreign key(job_id,store_id) references public.import_jobs(id,store_id) on delete cascade,
  check ((status='rejected')=(cardinality(error_codes)>0))
);

create index import_jobs_store_created_idx on public.import_jobs(store_id,created_at desc,id);
create index import_rows_retention_idx on public.import_rows(created_at,job_id,row_number);
alter table public.import_jobs enable row level security;
alter table public.import_rows enable row level security;
revoke all on public.import_jobs,public.import_rows from public,anon,authenticated,service_role;
grant select on public.import_jobs,public.import_rows to authenticated;

-- PF and PJ staging both use customer import permission. Products use their current editor permission until F6-02 defines a dedicated one.
create policy import_jobs_unit_read on public.import_jobs for select to authenticated using (
  store_id=(select private.current_store_id()) and (
    kind='customers' and (select private.store_can('clientes_importar'))
    or kind='products' and (select private.store_can('produtos_editar'))
  )
);
create policy import_rows_unit_read on public.import_rows for select to authenticated using (
  store_id=(select private.current_store_id()) and created_at>(select now()-interval '720 hours')
  and exists(select 1 from public.import_jobs j where j.id=import_rows.job_id and j.store_id=import_rows.store_id)
);

create function private.audit_import_legal_basis()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(new.store_id,new.created_by,'import.legal_basis_confirmed',jsonb_build_object(
    'job_id',new.id,'kind',new.kind,'origin',new.origin,'legal_basis_code',new.legal_basis_code,'confirmed_at',new.legal_basis_confirmed_at));
  return null;
end;
$$;
create trigger audit_import_legal_basis after insert on public.import_jobs for each row
  when(new.kind='customers') execute function private.audit_import_legal_basis();

create function private.lock_import_metadata()
returns trigger language plpgsql set search_path='' as $$
begin
  raise exception 'import provenance is immutable' using errcode='22023';
end;
$$;
create trigger lock_import_job_metadata before update on public.import_jobs for each row
  when ((old.id,old.store_id,old.kind,old.origin,old.mode,old.created_by,old.created_at,old.legal_basis_code,old.legal_basis_confirmed_at)
    is distinct from (new.id,new.store_id,new.kind,new.origin,new.mode,new.created_by,new.created_at,new.legal_basis_code,new.legal_basis_confirmed_at))
  execute function private.lock_import_metadata();
create trigger lock_import_row_metadata before update on public.import_rows for each row
  when ((old.job_id,old.store_id,old.row_number,old.fields,old.created_at) is distinct from (new.job_id,new.store_id,new.row_number,new.fields,new.created_at))
  execute function private.lock_import_metadata();

create function public.purge_expired_import_rows(p_limit integer default 5000)
returns integer language plpgsql security definer set search_path='' as $$
declare v_deleted integer;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode='42501';
  end if;
  if p_limit is null or p_limit not between 1 and 5000 then raise exception 'invalid import purge limit' using errcode='22023'; end if;
  with expired as (
    select r.job_id,r.row_number from public.import_rows r where r.created_at<=now()-interval '720 hours'
    order by r.created_at,r.job_id,r.row_number limit p_limit for update skip locked
  )
  delete from public.import_rows r using expired where r.job_id=expired.job_id and r.row_number=expired.row_number;
  get diagnostics v_deleted=row_count;
  return v_deleted;
end;
$$;

revoke all on function private.audit_import_legal_basis(),private.lock_import_metadata(),public.purge_expired_import_rows(integer)
  from public,anon,authenticated,service_role;
grant execute on function public.purge_expired_import_rows(integer) to service_role;
