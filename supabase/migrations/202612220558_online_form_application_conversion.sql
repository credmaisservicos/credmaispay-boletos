-- Online fichas with the complete document set become credit applications without store forwarding.

alter table public.pre_applications add column application_id uuid;
alter table public.pre_applications add constraint pre_applications_application_same_store
  foreign key (application_id, store_id) references public.applications(id, store_id);
create unique index pre_applications_application_unique on public.pre_applications(application_id)
  where application_id is not null;

alter table public.applications add column origin text not null default 'store'
  check (origin in ('store', 'online_form'));
alter table public.applications alter column created_by drop not null;
alter table public.applications alter column proposed_sale_amount_cents drop not null;
alter table public.applications alter column proposed_entry_cents drop not null;
alter table public.applications alter column proposed_installment_count drop not null;
alter table public.applications alter column proposed_installment_cents drop not null;
alter table public.applications alter column proposed_payment_frequency drop not null;
alter table public.applications alter column proposed_first_due_on drop not null;
alter table public.application_documents alter column uploaded_by drop not null;
alter table public.customers alter column created_by drop not null;

alter table public.application_documents drop constraint document_path_matches_parent;
alter table public.application_documents add constraint document_path_matches_parent check (
  object_path like store_id::text || '/' || application_id::text || '/%'
  or object_path like store_id::text || '/sessions/%'
);
alter table public.application_documents drop constraint bank_statement_requires_period;
alter table public.application_documents add constraint bank_statement_requires_period check (
  document_type <> 'bank_statement' or statement_month is not null
  or object_path like store_id::text || '/sessions/%'
);

create or replace function public.convert_pre_application(p_pre_application_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_pre public.pre_applications;
  v_customer public.customers;
  v_application uuid;
  v_product public.store_products;
  v_amount bigint;
  v_entry bigint;
  v_count integer;
  v_frequency text;
  v_rate integer;
  v_total bigint;
  v_installment bigint;
  v_first_due date := (now() at time zone 'America/Sao_Paulo')::date + 30;
  v_file record;
  v_type text;
begin
  select * into v_pre from public.pre_applications where id = p_pre_application_id for update;
  if not found then return null; end if;
  if v_pre.application_id is not null then return v_pre.application_id; end if;
  if v_pre.upload_session_id is null or v_pre.status = 'discarded' then return null; end if;

  if not exists (select 1 from public.upload_session_files f where f.session_id = v_pre.upload_session_id and f.slot = 'identity')
    or not exists (select 1 from public.upload_session_files f where f.session_id = v_pre.upload_session_id and f.slot = 'address')
    or not exists (select 1 from public.upload_session_files f where f.session_id = v_pre.upload_session_id and f.slot in ('bank_statement_1', 'bank_statement_2', 'bank_statement_3'))
    or not exists (select 1 from public.upload_session_files f where f.session_id = v_pre.upload_session_id and f.slot = 'payslip')
       and not exists (select 1 from public.upload_session_files f where f.session_id = v_pre.upload_session_id and f.slot = 'other_income') then
    return null;
  end if;

  select a.id into v_application from public.applications a
  where a.store_id = v_pre.store_id and a.request_key = v_pre.id for update;
  if v_application is null then
    select c.* into v_customer from public.customers c where c.store_id = v_pre.store_id and c.cpf = v_pre.cpf;
    if not found then
      insert into public.customers (store_id, full_name, cpf, birth_date, phone, email, postal_code, address_line,
        address_number, address_complement, neighborhood, city, state, occupation, monthly_income_cents, created_by)
      values (v_pre.store_id, v_pre.full_name, v_pre.cpf, v_pre.birth_date, v_pre.phone, coalesce(v_pre.email, ''),
        v_pre.postal_code, v_pre.address_line, v_pre.address_number, v_pre.address_complement, v_pre.neighborhood,
        v_pre.city, v_pre.state, v_pre.occupation, v_pre.monthly_income_cents, null)
      returning * into v_customer;
    end if;

    v_amount := v_pre.amount_cents;
    select p.* into v_product from public.store_products p
    where p.store_id = v_pre.store_id and p.active and lower(trim(p.name)) = lower(trim(coalesce(v_pre.product, '')))
    order by p.updated_at desc, p.id limit 1;
    if v_product.id is not null then
      v_count := v_product.installment_count;
      v_frequency := v_product.payment_frequency;
      v_entry := v_product.entry_cents;
    else
      v_count := 6;
      v_frequency := 'monthly';
      v_entry := 0;
    end if;
    select case v_frequency when 'weekly' then default_weekly_rate_bps when 'fortnightly' then default_fortnightly_rate_bps else default_addon_rate_bps end
      into v_rate from public.platform_settings where singleton;
    if v_amount is not null then
      v_entry := least(greatest(coalesce(v_entry, 0), 0), v_amount - 1);
      v_total := (v_amount - v_entry) + v_count::bigint * round(v_amount::numeric * v_rate / 10000)::bigint;
      v_installment := ceil(v_total::numeric / v_count)::bigint;
    else
      v_entry := null; v_count := null; v_installment := null; v_first_due := null;
    end if;

    insert into public.applications (request_key, store_id, customer_id, status, proposed_sale_amount_cents,
      proposed_entry_cents, proposed_installment_count, proposed_installment_cents, proposed_payment_frequency,
      proposed_first_due_on, sale_description, customer_waiting, created_by, submitted_at, consent_at, origin)
    values (v_pre.id, v_pre.store_id, v_customer.id, 'submitted', v_amount, v_entry, v_count, v_installment,
      case when v_amount is null then null else v_frequency end, v_first_due, nullif(v_pre.product, ''), false, null,
      now(), v_pre.consent_at, 'online_form') returning id into v_application;
  end if;

  for v_file in
    select distinct on (f.slot) f.slot, f.object_path, f.mime_type, f.file_size_bytes
    from public.upload_session_files f where f.session_id = v_pre.upload_session_id
    order by f.slot, f.created_at desc, f.id desc
  loop
    v_type := case when v_file.slot = 'bank_statement_1' or v_file.slot = 'bank_statement_2' or v_file.slot = 'bank_statement_3'
      then 'bank_statement' else v_file.slot end;
    if not exists (select 1 from public.application_documents d where d.application_id = v_application and d.object_path = v_file.object_path) then
      insert into public.application_documents (store_id, application_id, document_type, file_name, mime_type,
        file_size_bytes, object_path, statement_month, uploaded_by, active)
      values (v_pre.store_id, v_application, v_type, split_part(v_file.object_path, '/', 4), v_file.mime_type,
        v_file.file_size_bytes, v_file.object_path, null, null, true);
    end if;
  end loop;
  update public.pre_applications set application_id = v_application, status = 'converted', handled_at = coalesce(handled_at, now())
    where id = v_pre.id and application_id is null;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_pre.store_id, v_application, null, 'application.submitted', jsonb_build_object(
    'source', 'online_form', 'pre_application_id', v_pre.id, 'estimated_terms', true,
    'amount_defined', v_amount is not null));
  perform private.notify_operators(v_pre.store_id, 'application.submitted', '/operador/solicitacoes/' || v_application,
    v_application, jsonb_build_object('source', 'online_form', 'pre_application_id', v_pre.id));
  return v_application;
end;
$$;
revoke all on function public.convert_pre_application(uuid) from public, anon, authenticated;
grant execute on function public.convert_pre_application(uuid) to service_role;

-- The last uploaded file invokes the conversion; incomplete sessions remain customer-facing forms.
create or replace function public.register_upload_session_file(p_session_id uuid, p_slot text, p_object_path text, p_mime text, p_size bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare v_session public.upload_sessions; v_pre uuid;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_session from public.upload_sessions where id = p_session_id and expires_at > now();
  if not found then raise exception 'session expired' using errcode = '22023'; end if;
  if left(p_object_path, length(v_session.store_id::text || '/sessions/' || v_session.id::text || '/')) <> v_session.store_id::text || '/sessions/' || v_session.id::text || '/' then
    raise exception 'invalid path' using errcode = '42501';
  end if;
  if (select count(*) from public.upload_session_files where session_id = p_session_id) >= 20 then raise exception 'too many files' using errcode = '54000'; end if;
  insert into public.upload_session_files (session_id, store_id, slot, object_path, mime_type, file_size_bytes)
    values (p_session_id, v_session.store_id, p_slot, p_object_path, p_mime, p_size);
  if v_session.created_by is not null then
    insert into public.user_notifications (user_id, store_id, event_type, href, details)
      values (v_session.created_by, v_session.store_id, 'upload.received', null, jsonb_build_object('slot', p_slot, 'session_id', p_session_id));
  end if;
  select id into v_pre from public.pre_applications where upload_session_id = p_session_id;
  if v_pre is not null then perform public.convert_pre_application(v_pre); end if;
end; $$;
revoke all on function public.register_upload_session_file(uuid, text, text, text, bigint) from public, anon, authenticated;
grant execute on function public.register_upload_session_file(uuid, text, text, text, bigint) to service_role;

-- Online requests have no staff author: the refresh publisher must accept a null staff before the backfill runs.
create or replace function private.publish_store_application_refresh()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_store uuid:=case when tg_op='DELETE' then old.store_id else new.store_id end;
  v_staff uuid:=case when tg_op='DELETE' then old.created_by else new.created_by end;
begin
  insert into public.store_application_refresh(store_id,staff_user_id) values(v_store,null)
    on conflict(store_id,staff_user_id) do update set changed_at=excluded.changed_at;
  if v_staff is not null then
    insert into public.store_application_refresh(store_id,staff_user_id) values(v_store,v_staff)
      on conflict(store_id,staff_user_id) do update set changed_at=excluded.changed_at;
  end if;
  return null;
end; $$;

do $$
declare v_pre record;
begin
  for v_pre in
    select p.id from public.pre_applications p
    where p.application_id is null and p.upload_session_id is not null
      and exists (select 1 from public.upload_session_files f where f.session_id = p.upload_session_id and f.slot = 'identity')
      and exists (select 1 from public.upload_session_files f where f.session_id = p.upload_session_id and f.slot = 'address')
      and exists (select 1 from public.upload_session_files f where f.session_id = p.upload_session_id and f.slot = 'bank_statement_1')
      and exists (select 1 from public.upload_session_files f where f.session_id = p.upload_session_id and f.slot = 'bank_statement_2')
      and exists (select 1 from public.upload_session_files f where f.session_id = p.upload_session_id and f.slot = 'bank_statement_3')
      and (exists (select 1 from public.upload_session_files f where f.session_id = p.upload_session_id and f.slot = 'payslip')
        or exists (select 1 from public.upload_session_files f where f.session_id = p.upload_session_id and f.slot = 'other_income'))
  loop
    perform public.convert_pre_application(v_pre.id);
  end loop;
end; $$;

create or replace function public.operator_analysis_queue(p_page integer default 1,p_filter text default 'todos',p_query text default '',p_store uuid default null,p_min bigint default null,p_max bigint default null,p_mine boolean default false,p_order text default 'espera')
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_uid uuid:=auth.uid();v jsonb;v_digits text;v_target integer;
begin
 if not private.is_operator() then raise exception 'operator required' using errcode='42501';end if;
 if p_filter is null or p_filter not in('todos','na-loja','aguardando','em-analise','informacao') or p_query is null or length(p_query)>100
 or p_order is null or p_order not in('espera','maior','menor','recentes') or p_mine is null then raise exception 'invalid queue filter' using errcode='22023';end if;
 select coalesce(response_target_minutes,30) into v_target from public.platform_settings where singleton;
 v_digits:=regexp_replace(p_query,'[^0-9]','','g');
 with base as materialized (
  select a.id,a.protocol,a.status,a.store_id,a.customer_id,a.proposed_sale_amount_cents,a.proposed_installment_count,a.proposed_installment_cents,
   a.proposed_payment_frequency,a.sale_description,a.customer_waiting,a.submitted_at,a.created_at,a.origin,
   c.full_name customer_name,c.cpf,s.name store_name,x.user_id assigned_to,ai.recommendation,
   (a.status='submitted' and coalesce(a.submitted_at,a.created_at)<now()-make_interval(mins=>coalesce(v_target,30))) late
  from public.applications a join public.customers c on c.id=a.customer_id and c.store_id=a.store_id
  join public.stores s on s.id=a.store_id
  left join public.application_assignments x on x.application_id=a.id
  left join public.application_ai_reviews ai on ai.application_id=a.id
  where a.status in('submitted','in_review','needs_information')
 ), searched as materialized (
  select * from base where (p_store is null or store_id=p_store) and (p_min is null or proposed_sale_amount_cents>=p_min)
   and (p_max is null or proposed_sale_amount_cents<=p_max) and (not p_mine or assigned_to=v_uid)
   and (p_query='' or strpos(lower(customer_name),lower(p_query))>0 or strpos(lower(protocol),lower(p_query))>0
    or strpos(lower(store_name),lower(p_query))>0 or (length(v_digits)>=3 and strpos(cpf,v_digits)>0))
 ), filtered as materialized (
  select * from searched where case p_filter when 'todos' then true when 'na-loja' then customer_waiting and status='submitted'
   when 'aguardando' then status='submitted' when 'em-analise' then status='in_review' when 'informacao' then status='needs_information' else false end
 ), totals as(select count(*) n,greatest(1,ceil(count(*)::numeric/40)::int) pages from filtered),
 numbered as (
  select *,row_number() over(order by
   case when p_order='espera' then case when customer_waiting and status='submitted' then 0 else 1 end end,
   case when p_order='maior' then proposed_sale_amount_cents end desc,
   case when p_order='menor' then proposed_sale_amount_cents end,
   case when p_order='recentes' then coalesce(submitted_at,created_at) end desc,
   coalesce(submitted_at,created_at),id) rn from filtered
 ), page as(select * from numbered where rn>(greatest(1,least(coalesce(p_page,1), (select pages from totals)))-1)*40
   and rn<=greatest(1,least(coalesce(p_page,1),(select pages from totals)))*40)
 select jsonb_build_object('count',(select n from totals),'page_count',(select pages from totals),
  'page',greatest(1,least(coalesce(p_page,1),(select pages from totals))),
  'total_open',(select count(*) from base),'late_count',(select count(*) from base where late),
  'late_waiting_count',(select count(*) from base where late and customer_waiting),
  'waiting_count',(select count(*) from base where customer_waiting and status='submitted'),
  'open_counts',jsonb_build_object('aguardando',(select count(*) from base where status='submitted'),'em-analise',(select count(*) from base where status='in_review'),'informacao',(select count(*) from base where status='needs_information')),
  'counts',jsonb_build_object('todos',(select count(*) from searched),'na-loja',(select count(*) from searched where customer_waiting and status='submitted'),
   'aguardando',(select count(*) from searched where status='submitted'),'em-analise',(select count(*) from searched where status='in_review'),'informacao',(select count(*) from searched where status='needs_information')),
  'items',coalesce((select jsonb_agg(to_jsonb(p)-'cpf'-'rn' order by rn) from page p),'[]'::jsonb)) into v;
 return v;
end$$;
revoke all on function public.operator_analysis_queue(integer,text,text,uuid,bigint,bigint,boolean,text) from public,anon;
grant execute on function public.operator_analysis_queue(integer,text,text,uuid,bigint,bigint,boolean,text) to authenticated;

-- System-origin applications have no staff creator; avoid inserting the NULL refresh row twice.
notify pgrst, 'reload schema';
