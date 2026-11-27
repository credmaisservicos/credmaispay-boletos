alter table public.import_jobs
  add column parent_job_id uuid,
  add column batch_offset integer,
  add column batch_fingerprint bytea,
  add column received_rows integer not null default 0 check(received_rows between 0 and total_rows),
  add column prepared_at timestamptz,
  add column queued_at timestamptz,
  add column confirmation_aal text check(confirmation_aal in ('aal1','aal2')),
  add column error_code text check(error_code in ('access_revoked','preview_stale')),
  add constraint import_jobs_parent_same_store foreign key(parent_job_id,store_id) references public.import_jobs(id,store_id),
  add constraint import_jobs_bulk_batch check(
    (parent_job_id is null and batch_offset is null and batch_fingerprint is null)
    or (parent_job_id is not null and parent_job_id<>id and batch_offset is not null and batch_offset between 0 and 19999
      and batch_fingerprint is not null and octet_length(batch_fingerprint)=32 and total_rows between 1 and 500)
  );
create unique index import_jobs_bulk_offsets on public.import_jobs(parent_job_id,batch_offset) where parent_job_id is not null;
create index import_jobs_bulk_queue on public.import_jobs(queued_at,id) where status='running' and queued_at is not null;

alter policy import_jobs_unit_read on public.import_jobs using (
  store_id=(select private.current_store_id())
  and (
    case when parent_job_id is not null or total_rows>500 then created_by=(select auth.uid())
      else true end
  )
  and (
    kind='customers' and (select private.store_can('clientes_importar'))
      and (created_by=(select auth.uid()) or ((select private.store_sees_all()) and (select private.store_can('clientes_ler'))))
    or kind='products' and (select private.store_can('produtos_importar'))
  )
);

create function private.bulk_import_access(p_kind text,p_writing boolean default true)
returns uuid language plpgsql stable set search_path='' as $$
declare v_store uuid:=(select private.current_store_id());
begin
  if (select auth.uid()) is null or v_store is null or private.store_can(
      case p_kind when 'customers' then 'clientes_importar' when 'products' then 'produtos_importar' end) is not true
    or (p_writing and p_kind='customers' and coalesce(public.store_billing_block(v_store),true)) then
    raise exception 'store import access required' using errcode='42501';
  end if;
  return v_store;
end;
$$;

-- Every client-side transition validates the persisted author and the current active unit.
create function private.owned_bulk_import(p_job_id uuid,p_lock boolean default true)
returns public.import_jobs language plpgsql volatile set search_path='' as $$
declare v_job public.import_jobs;
begin
  if p_lock then
    perform 1 from public.import_jobs j where j.id=p_job_id and j.store_id=(select private.current_store_id())
      and j.created_by=(select auth.uid()) for update;
  end if;
  select j.* into v_job from public.import_jobs j where j.id=p_job_id and j.parent_job_id is null
    and j.origin in ('spreadsheet','json') and j.total_rows>500 and j.store_id=(select private.current_store_id())
    and j.created_by=(select auth.uid());
  if not found then raise exception 'store import unavailable' using errcode='42501'; end if;
  perform private.bulk_import_access(v_job.kind,p_lock);
  return v_job;
end;
$$;

create function public.start_store_bulk_import(
  p_job_id uuid,p_kind text,p_origin text,p_mode text,p_total_rows integer,p_basis_confirmed boolean
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_store uuid; v_job public.import_jobs;
begin
  if p_job_id is null or p_kind is null or p_kind not in ('customers','products')
    or p_origin is null or p_origin not in ('spreadsheet','json')
    or p_mode is null or p_mode not in ('fill_missing','overwrite')
    or p_total_rows is null or p_total_rows not between 501 and 20000
    or (p_kind='customers' and p_basis_confirmed is distinct from true) then
    raise exception 'invalid large store import' using errcode='22023';
  end if;
  v_store:=private.bulk_import_access(p_kind);
  insert into public.import_jobs(id,store_id,kind,origin,mode,total_rows,created_by,legal_basis_code,legal_basis_confirmed_at)
  values(p_job_id,v_store,p_kind,p_origin,p_mode,p_total_rows,(select auth.uid()),
    case when p_kind='customers' then 'declared_by_store' end,case when p_kind='customers' then now() end)
  on conflict(id) do nothing;
  v_job:=private.owned_bulk_import(p_job_id);
  if (v_job.kind,v_job.origin,v_job.mode,v_job.total_rows) is distinct from (p_kind,p_origin,p_mode,p_total_rows) then
    raise exception 'upload settings changed' using errcode='22023';
  end if;
  return p_job_id;
end;
$$;

create function public.append_store_bulk_import(p_job_id uuid,p_offset integer,p_rows jsonb)
returns integer language plpgsql security definer set search_path=''
as $$
declare v_job public.import_jobs:=private.owned_bulk_import(p_job_id);
  v_child uuid; v_size integer; v_fingerprint bytea; v_existing bytea; v_received integer;
  v_previous_bulk_child text;
begin
  if p_offset is null or p_offset<0 or jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'invalid import offset or batch' using errcode='22023';
  end if;
  v_size:=jsonb_array_length(p_rows);
  if v_size not between 1 and 500 or octet_length(p_rows::text)>262144 or p_offset>v_job.total_rows-v_size then
    raise exception 'invalid large import batch size' using errcode='22023';
  end if;
  v_fingerprint:=extensions.digest(p_rows::text,'sha256');
  select j.batch_fingerprint into v_existing from public.import_jobs j where j.parent_job_id=v_job.id and j.batch_offset=p_offset;
  if found then
    if v_existing<>v_fingerprint then raise exception 'different rows for the same import offset' using errcode='22023'; end if;
    return v_job.received_rows;
  end if;
  if p_offset<>v_job.received_rows or v_job.status<>'staged' or v_job.prepared_at is not null
    or v_job.created_at<=statement_timestamp()-interval '720 hours' then
    raise exception 'import offset or state changed' using errcode='22023';
  end if;
  -- Supabase Postgres 15 rejects custom parameters in the function's SET clause for the migration role.
  v_previous_bulk_child:=current_setting('app.import_bulk_child',true);
  perform set_config('app.import_bulk_child','1',true);
  v_child:=case v_job.kind
    when 'customers' then public.preview_store_customer_import(p_rows,true,v_job.mode,v_job.origin)
    else public.preview_store_product_import(p_rows,v_job.mode,v_job.origin) end;
  perform set_config('app.import_bulk_child',coalesce(v_previous_bulk_child,''),true);

  update public.import_jobs set parent_job_id=v_job.id,batch_offset=p_offset,batch_fingerprint=v_fingerprint where id=v_child;
  update public.import_jobs set received_rows=received_rows+v_size where id=v_job.id returning received_rows into v_received;
  return v_received;
end;
$$;

-- The durable parent owns the usage metrics. The child insert happens before its parent link is attached.
create or replace function private.record_import_product_events()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  v_role text;
  v_properties jsonb:=jsonb_build_object('kind',new.kind,'origin',new.origin);
begin
  if new.parent_job_id is not null or current_setting('app.import_bulk_child',true)='1'
    or new.store_id is distinct from (select private.current_store_id()) or not private.feature_enabled('metricas_de_uso') then return null; end if;
  select u.role::text into v_role from private.active_unit() u limit 1;
  if tg_op='INSERT' then
    insert into private.product_events(event,panel,store_id,actor_role,properties)
    values ('import.started','loja',new.store_id,v_role,v_properties);
    return null;
  end if;
  if old.status<>new.status and new.status='completed' then
    insert into private.product_events(event,panel,store_id,actor_role,properties)
    values ('import.completed','loja',new.store_id,v_role,v_properties);
  end if;
  if old.rejected_rows=0 and (new.rejected_rows>0 or (old.status<>new.status and new.status='failed')) then
    insert into private.product_events(event,panel,store_id,actor_role,properties)
    values ('import.with_errors','loja',new.store_id,v_role,v_properties);
  end if;
  return null;
exception when check_violation then
  -- An unavailable partition or incompatible metric cannot stop a store import.
  return null;
end;
$$;

create function public.prepare_store_bulk_import(p_job_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_job public.import_jobs:=private.owned_bulk_import(p_job_id); v_rows integer; v_rejected integer;
begin
  if v_job.prepared_at is not null then return; end if;
  if v_job.status<>'staged' or v_job.received_rows<>v_job.total_rows then
    raise exception 'complete the import upload first' using errcode='22023';
  end if;
  select count(*) into v_rows from public.import_jobs j join public.import_rows r on r.job_id=j.id
    where j.parent_job_id=v_job.id and r.created_at>statement_timestamp()-interval '720 hours';
  if v_rows<>v_job.total_rows then raise exception 'import preview expired' using errcode='P0D05'; end if;

  if v_job.kind='customers' then
    with candidates as (
      select r.job_id,r.row_number,count(*) over(partition by regexp_replace(r.fields->>'cpf','\D','','g')) as matches
      from public.import_rows r join public.import_jobs j on j.id=r.job_id
      where j.parent_job_id=v_job.id and (r.status='staged' or r.error_codes=array['duplicate_cpf'])
    )
    update public.import_rows r set status='rejected',proposed_action=null,normalized_fields=null,error_codes=array['duplicate_cpf']
    from candidates x where x.matches>1 and r.job_id=x.job_id and r.row_number=x.row_number and r.status='staged';
  else
    with candidates as materialized (
      select r.job_id,r.row_number,
        nullif(lower(trim(r.fields->>'sku')),'') as sku,nullif(trim(r.fields->>'barcode'),'') as barcode,
        nullif(lower(trim(r.fields->>'name')),'') as name,coalesce(lower(trim(r.fields->>'brand')),'') as brand,
        (case when r.status='staged' then r.normalized_fields
          else private.plan_store_product_import(v_job.store_id,r.fields,v_job.mode) end)->>'target_id' as target
      from public.import_rows r join public.import_jobs j on j.id=r.job_id
      where j.parent_job_id=v_job.id and (r.status='staged' or r.error_codes=array['duplicate_in_batch'])
    ), matches as (
      select x.*,
        count(*) over(partition by sku) as sku_matches,count(*) over(partition by barcode) as barcode_matches,
        count(*) over(partition by target) as target_matches,count(*) over(partition by name,brand) as name_matches,
        count(*) filter(where sku is null and barcode is null) over(partition by name,brand) as name_only_matches
      from candidates x
    )
    update public.import_rows r set status='rejected',proposed_action=null,normalized_fields=null,error_codes=array['duplicate_in_batch']
    from matches x where r.job_id=x.job_id and r.row_number=x.row_number and r.status='staged' and (
      (x.sku is not null and x.sku_matches>1) or (x.barcode is not null and x.barcode_matches>1) or
      (x.target is not null and x.target_matches>1) or (x.name is not null and x.name_matches>1 and x.name_only_matches>0)
    );
  end if;
  with rejects as (
    select j.id,count(*) filter(where r.status='rejected') as amount
    from public.import_jobs j join public.import_rows r on r.job_id=j.id where j.parent_job_id=v_job.id group by j.id
  ), counted as (
    update public.import_jobs j set rejected_rows=x.amount from rejects x where j.id=x.id returning j.rejected_rows
  ) select coalesce(sum(rejected_rows),0) into v_rejected from counted;
  update public.import_jobs set prepared_at=now(),rejected_rows=v_rejected where id=v_job.id;
end;
$$;

create function public.queue_store_bulk_import(p_job_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_job public.import_jobs:=private.owned_bulk_import(p_job_id);
begin
  if v_job.queued_at is not null then return; end if;
  if v_job.status<>'staged' or v_job.prepared_at is null or v_job.rejected_rows=v_job.total_rows then
    raise exception 'review the import before confirming' using errcode='22023';
  end if;
  if v_job.created_at<=statement_timestamp()-interval '720 hours' then
    raise exception 'import preview expired' using errcode='P0D05';
  end if;
  update public.import_jobs set queued_at=now(),status='running',
    confirmation_aal=case when (select auth.jwt()->>'aal')='aal2' then 'aal2' else 'aal1' end
    where id=v_job.id;
end;
$$;

create function public.read_store_bulk_import(p_job_id uuid,p_after integer default 0)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_job public.import_jobs:=private.owned_bulk_import(p_job_id,false); v_rows jsonb; v_next integer;
begin
  if p_after is null or p_after<0 or p_after>=v_job.total_rows then raise exception 'invalid import page' using errcode='22023'; end if;
  with entries as (
    select j.batch_offset+r.row_number as row_number,
      coalesce(r.source_line,case when (r.fields->>'line') ~ '^[1-9][0-9]{0,6}$' then (r.fields->>'line')::integer
        when v_job.origin='json' then j.batch_offset+r.row_number end) as source_line,
      r.fields,r.normalized_fields,r.proposed_action,r.error_codes
    from public.import_jobs j join public.import_rows r on r.job_id=j.id
    where j.parent_job_id=v_job.id and v_job.prepared_at is not null
      and j.batch_offset+j.total_rows>p_after and j.batch_offset+r.row_number>p_after
      and r.created_at>statement_timestamp()-interval '720 hours'
    order by j.batch_offset+r.row_number limit 26
  ), numbered as (
    select e.*,row_number() over(order by e.row_number) as pos from entries e
  )
  select coalesce(jsonb_agg(to_jsonb(n)-'pos' order by n.row_number) filter(where n.pos<=25),'[]'::jsonb),
    case when count(*)>25 then max(n.row_number) filter(where n.pos<=25) end into v_rows,v_next from numbered n;
  return to_jsonb(v_job)-array['store_id','created_by','legal_basis_code','legal_basis_confirmed_at','parent_job_id',
    'batch_offset','batch_fingerprint','confirmation_aal','nfe_margin_bps','nfe_stock_entries','nfe_classified_rows']
    || jsonb_build_object('rows',v_rows,'next_after',v_next);
end;
$$;

-- Keep the single-batch entry points. Children are only applied by the confirmed job's worker.
alter function public.apply_store_customer_import(uuid) set schema private;
revoke all on function private.apply_store_customer_import(uuid) from public,anon,authenticated,service_role;

create function public.apply_store_customer_import(p_job_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.import_jobs j where j.id=p_job_id and j.parent_job_id is null
    and j.total_rows<=500 and j.store_id=(select private.current_store_id()) and j.created_by=(select auth.uid()) and j.kind='customers') then
    raise exception 'customer import unavailable' using errcode='42501';
  end if;
  return private.apply_store_customer_import(p_job_id);
end;
$$;

create or replace function public.apply_store_product_import(p_job_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if (select auth.uid()) is null or (select private.current_store_id()) is null or not (select private.store_can('produtos_importar')) then
    raise exception 'product import access required' using errcode='42501';
  end if;
  if not exists(select 1 from public.import_jobs j where j.id=p_job_id and j.parent_job_id is null and j.total_rows<=500
      and j.store_id=(select private.current_store_id()) and j.kind='products' and j.origin<>'nfe') then
    raise exception 'product import unavailable' using errcode='42501';
  end if;
  return private.apply_store_product_import(p_job_id);
end;
$$;

-- Only the service worker can enter this private scope. Its identity and MFA level come from the
-- confirmed request stored with the job. Preserve the worker's request context across batches.
create function private.apply_confirmed_bulk_import_batch(p_job public.import_jobs,p_batch uuid)
returns public.import_jobs language plpgsql set search_path=''
as $$
declare v_can_read boolean; v_job public.import_jobs; v_result jsonb; v_reason text;
  v_context_keys text[]:=array['request.headers','request.jwt.claims','request.jwt.claim','request.jwt.claim.sub','request.jwt.claim.role'];
  v_previous_context text[]:='{}';
  v_key text;
begin
  foreach v_key in array v_context_keys loop
    v_previous_context:=array_append(v_previous_context,current_setting(v_key,true));
    perform set_config(v_key,'',true);
  end loop;
  if p_job.queued_at is not null and p_job.confirmation_aal is not null
    and exists(select 1 from auth.users u where u.id=p_job.created_by and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=statement_timestamp())) then
    perform set_config('request.headers',jsonb_build_object('x-active-store',p_job.store_id)::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',p_job.created_by,'aal',p_job.confirmation_aal)::text,true);
  end if;

  -- Expected stale/permission failures roll back this batch with every write from the apply routine.
  begin
    if private.bulk_import_access(p_job.kind) is distinct from p_job.store_id then
      raise exception 'store import unit no longer available' using errcode='42501';
    end if;
    if p_job.kind='customers' then
      v_can_read:=private.store_can('clientes_ler');
      v_result:=private.apply_store_customer_import_for_unit(p_job.store_id,p_job.created_by,p_batch,
        v_can_read,private.store_sees_all(),v_can_read and private.store_can('clientes_editar'));
    else
      v_result:=private.apply_store_product_import_for_unit(p_job.store_id,p_job.created_by,p_batch);
    end if;
  exception
    when insufficient_privilege then v_reason:='access_revoked';
    when sqlstate 'P0D05' or sqlstate 'P0D04' or unique_violation then v_reason:='preview_stale';
  end;
  if v_reason is null then
    update public.import_jobs j set
      status=case when exists(select 1 from public.import_jobs b where b.parent_job_id=p_job.id and b.status='staged')
        then 'running' else 'completed' end,
      created_rows=j.created_rows+(v_result->>'created')::integer,
      updated_rows=j.updated_rows+(v_result->>'updated')::integer,
      skipped_rows=j.skipped_rows+(v_result->>'skipped')::integer
      where j.id=p_job.id returning j.* into v_job;
  else
    update public.import_jobs j set status='failed',error_code=v_reason where j.id=p_job.id returning j.* into v_job;
  end if;
  for v_index in 1..cardinality(v_context_keys) loop
    perform set_config(v_context_keys[v_index],coalesce(v_previous_context[v_index],''),true);
  end loop;
  return v_job;
end;
$$;

do $$
declare v_condition text;
begin
  select pg_get_expr(conbin,conrelid) into strict v_condition from pg_constraint
  where conrelid='public.user_notifications'::regclass and conname='user_notifications_event_type_check';
  alter table public.user_notifications drop constraint user_notifications_event_type_check;
  execute format('alter table public.user_notifications add constraint user_notifications_event_type_check check ((%s) or event_type=%L)',
    v_condition,'import.completed');
end;
$$;

create function public.process_store_bulk_import_batch()
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_job public.import_jobs; v_child public.import_jobs;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select j.* into v_job from public.import_jobs j
    where j.status='running' and j.queued_at is not null
    order by j.queued_at,j.id limit 1 for update skip locked;
  if not found then return '{"status":"idle"}'; end if;
  select j.* into strict v_child from public.import_jobs j where j.parent_job_id=v_job.id and j.status='staged'
    order by j.batch_offset limit 1;

  v_job:=private.apply_confirmed_bulk_import_batch(v_job,v_child.id);
  if v_job.status in ('completed','failed') then
    insert into public.user_notifications(user_id,store_id,event_type,href,details)
    values(v_job.created_by,v_job.store_id,'import.completed','/loja/importacoes/'||v_job.id,
      jsonb_build_object('status',v_job.status,'kind',v_job.kind,'created',v_job.created_rows,
        'updated',v_job.updated_rows,'skipped',v_job.skipped_rows,'rejected',v_job.rejected_rows));
  end if;
  return jsonb_build_object('status',v_job.status,'job_id',v_job.id,
    'processed_rows',case when v_job.status='failed' then 0 else v_child.total_rows end);
end;
$$;

alter function public.export_store_import_errors(uuid) set schema private;
revoke all on function private.export_store_import_errors(uuid) from public,anon,authenticated,service_role;

create function public.export_store_import_errors(p_job_id uuid)
returns table(row_number integer,source_line integer,error_codes text[])
language plpgsql security definer set search_path='' as $$
declare v_job public.import_jobs; v_count integer;
begin
  if exists(select 1 from public.import_jobs j where j.id=p_job_id and j.parent_job_id is not null) then
    raise exception 'import batch unavailable' using errcode='42501';
  end if;
  if not exists(select 1 from public.import_jobs j where j.id=p_job_id and j.total_rows>500) then
    return query select e.* from private.export_store_import_errors(p_job_id) e;
    return;
  end if;
  v_job:=private.owned_bulk_import(p_job_id,false);
  if v_job.prepared_at is null or v_job.created_at<=statement_timestamp()-interval '720 hours' then
    raise exception 'import report unavailable' using errcode='P0D05';
  end if;
  return query select j.batch_offset+r.row_number,
    coalesce(r.source_line,case when (r.fields->>'line') ~ '^[1-9][0-9]{0,6}$' then (r.fields->>'line')::integer
      when v_job.origin='json' then j.batch_offset+r.row_number end),r.error_codes
    from public.import_rows r join public.import_jobs j on j.id=r.job_id
    where j.parent_job_id=v_job.id and r.status='rejected' and r.created_at>statement_timestamp()-interval '720 hours'
    order by j.batch_offset+r.row_number;
  get diagnostics v_count=row_count;
  insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_job.store_id,v_job.created_by,'data.exported',jsonb_build_object(
      'scope','loja/importacoes/erros','job_id',v_job.id,'kind',v_job.kind,'row_count',v_count));
end;
$$;

-- Aggregating on the server keeps the CSV complete even when the REST gateway caps result rows.
create function public.export_store_import_error_report(p_job_id uuid)
returns jsonb language sql security invoker set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(e) order by e.row_number),'[]'::jsonb)
  from public.export_store_import_errors(p_job_id) e
$$;

revoke all on function private.bulk_import_access(text,boolean),private.owned_bulk_import(uuid,boolean),
  private.apply_confirmed_bulk_import_batch(public.import_jobs,uuid),public.start_store_bulk_import(uuid,text,text,text,integer,boolean),
  public.append_store_bulk_import(uuid,integer,jsonb),public.prepare_store_bulk_import(uuid),public.queue_store_bulk_import(uuid),
  public.read_store_bulk_import(uuid,integer),public.process_store_bulk_import_batch(),public.apply_store_customer_import(uuid),
  public.export_store_import_errors(uuid),public.export_store_import_error_report(uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.start_store_bulk_import(uuid,text,text,text,integer,boolean),
  public.append_store_bulk_import(uuid,integer,jsonb),public.prepare_store_bulk_import(uuid),public.queue_store_bulk_import(uuid),
  public.read_store_bulk_import(uuid,integer),public.apply_store_customer_import(uuid),public.export_store_import_errors(uuid),
  public.export_store_import_error_report(uuid)
  to authenticated;
grant execute on function public.process_store_bulk_import_batch() to service_role;

notify pgrst,'reload schema';
