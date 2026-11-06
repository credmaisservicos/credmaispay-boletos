-- Management actions keep business history and validate tenant/capability again in each RPC.
alter table public.customers add column archived_at timestamptz;
alter table public.applications add column archived_at timestamptz, add column discarded_at timestamptz;
alter table public.applications alter column consent_at drop not null;
alter table public.applications add constraint applications_consent_required check (status = 'draft' or consent_at is not null);
create index customers_archive_idx on public.customers (store_id, archived_at, full_name);
create index applications_archive_idx on public.applications (store_id, archived_at, discarded_at, created_at desc);
alter table public.stock_movements add column reversal_of uuid references public.stock_movements(id);
create unique index stock_movements_reversal_unique on public.stock_movements(reversal_of) where reversal_of is not null;

create function private.crm_can_manage(p_store uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and (
    (p_store = (select private.current_store_id()) and (select private.store_can('vender')))
    or (select private.operator_can('credit')));
$$;
revoke all on function private.crm_can_manage(uuid) from public, anon, authenticated;

-- Match the existing customers_read/applications_read ownership gates as well as capability.
-- SECURITY DEFINER mutations cannot rely on the caller's SELECT RLS being applied implicitly.
create function private.crm_can_customer(p_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.customers c where c.id = p_id and private.crm_can_manage(c.store_id)
    and ((select private.operator_can('credit')) or (select private.store_sees_all())
      or c.created_by = (select auth.uid()) or exists (select 1 from public.applications a
        where a.customer_id = c.id and a.store_id = c.store_id and a.created_by = (select auth.uid()))));
$$;
revoke all on function private.crm_can_customer(uuid) from public, anon, authenticated;

create function private.crm_can_application(p_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.applications a where a.id = p_id and private.crm_can_manage(a.store_id)
    and ((select private.operator_can('credit')) or (select private.store_sees_all()) or a.created_by = (select auth.uid())));
$$;
revoke all on function private.crm_can_application(uuid) from public, anon, authenticated;

create function private.crm_contact_locked(p_cpf text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.applications a join public.customers c on c.id = a.customer_id where c.cpf = p_cpf and a.submitted_at is not null)
    or exists (select 1 from public.customer_sessions s where s.cpf = p_cpf);
$$;
revoke all on function private.crm_contact_locked(text) from public, anon, authenticated;

create function public.customer_contact_locked(p_customer_id uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v public.customers;
begin
  select * into v from public.customers where id = p_customer_id and private.crm_can_customer(id);
  if not found or not private.crm_can_manage(v.store_id) then raise exception 'customer access denied' using errcode = '42501'; end if;
  return private.crm_contact_locked(v.cpf);
end; $$;

create function public.save_customer_registration(p_id uuid, p_store_id uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v public.customers; v_id uuid; v_cpf text := p_data->>'cpf';
begin
  if not private.crm_can_manage(p_store_id) or (p_id is not null and not private.crm_can_customer(p_id)) then raise exception 'customer access denied' using errcode = '42501'; end if;
  if jsonb_typeof(p_data) <> 'object' or length(trim(coalesce(p_data->>'full_name',''))) not between 2 and 180
    or coalesce(v_cpf,'') !~ '^[0-9]{11}$' or coalesce(p_data->>'phone','') !~ '^[0-9]{10,11}$'
    or length(coalesce(p_data->>'email','')) not between 3 and 254
    or length(coalesce(p_data->>'address_line','')) > 180 or length(coalesce(p_data->>'address_number','')) > 30
    or length(coalesce(p_data->>'address_complement','')) > 100 or length(coalesce(p_data->>'neighborhood','')) > 100
    or length(coalesce(p_data->>'city','')) > 100 or length(coalesce(p_data->>'occupation','')) > 120
    or ((p_data->>'birth_date')::date is not null and ((p_data->>'birth_date')::date < date '1900-01-01' or (p_data->>'birth_date')::date >= (now() at time zone 'America/Sao_Paulo')::date))
    or ((p_data->>'monthly_income_cents')::bigint is not null and (p_data->>'monthly_income_cents')::bigint not between 0 and 99999999999)
    or (p_data->>'postal_code' is not null and p_data->>'postal_code' !~ '^[0-9]{8}$')
    then raise exception 'invalid registration' using errcode = '22023'; end if;
  -- Serialize all CRM contact writes for the same CPF, including separate store registrations.
  perform pg_advisory_xact_lock(hashtextextended(v_cpf, 0));
  if p_id is null then
    -- A new store registration must not silently become a new login contact for an existing identity.
    if private.crm_contact_locked(v_cpf) and not exists (select 1 from public.customers c where c.cpf = v_cpf and regexp_replace(c.phone, '\D', '', 'g') = p_data->>'phone' and lower(trim(c.email)) = lower(trim(p_data->>'email'))) then
      raise exception 'verified contact required' using errcode = '55000';
    end if;
    insert into public.customers (store_id, full_name, cpf, phone, email, birth_date, postal_code, address_line, address_number, address_complement, neighborhood, city, state, occupation, monthly_income_cents, created_by)
    values (p_store_id, trim(p_data->>'full_name'), v_cpf, p_data->>'phone', p_data->>'email', (p_data->>'birth_date')::date,
      p_data->>'postal_code', p_data->>'address_line', p_data->>'address_number', p_data->>'address_complement', p_data->>'neighborhood',
      p_data->>'city', p_data->>'state', p_data->>'occupation', (p_data->>'monthly_income_cents')::bigint, (select auth.uid())) returning id into v_id;
  else
    select * into v from public.customers where id = p_id and store_id = p_store_id and private.crm_can_customer(id) for update;
    if not found then raise exception 'customer not found' using errcode = 'P0002'; end if;
    if v.cpf <> v_cpf then raise exception 'CPF is immutable' using errcode = '22023'; end if;
    if private.crm_contact_locked(v.cpf) and (regexp_replace(v.phone, '\D', '', 'g') is distinct from p_data->>'phone' or lower(trim(v.email)) is distinct from lower(trim(p_data->>'email'))) then
      raise exception 'verified contact required' using errcode = '55000';
    end if;
    update public.customers set full_name = trim(p_data->>'full_name'), phone = p_data->>'phone', email = p_data->>'email',
      birth_date = (p_data->>'birth_date')::date, postal_code = p_data->>'postal_code', address_line = p_data->>'address_line',
      address_number = p_data->>'address_number', address_complement = p_data->>'address_complement', neighborhood = p_data->>'neighborhood',
      city = p_data->>'city', state = p_data->>'state', occupation = p_data->>'occupation', monthly_income_cents = (p_data->>'monthly_income_cents')::bigint, updated_at = now()
      where id = p_id returning id into v_id;
  end if;
  insert into public.audit_events(store_id, actor_id, event_type, details)
    values (p_store_id, (select auth.uid()), case when p_id is null then 'customer.created' else 'customer.registration_updated' end, jsonb_build_object('customer_id',v_id));
  return v_id;
end; $$;

create function public.manage_customer_registration(p_id uuid, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.customers;
begin
  select * into v from public.customers where id = p_id and private.crm_can_customer(id) for update;
  if not found or not private.crm_can_manage(v.store_id) then raise exception 'customer access denied' using errcode = '42501'; end if;
  if p_action = 'delete' then
    if exists (select 1 from public.applications where customer_id = v.id)
      or exists (select 1 from public.store_customer_notes where customer_id = v.id)
      or exists (select 1 from public.store_customer_tags where customer_id = v.id)
      or exists (select 1 from public.customer_references where customer_id = v.id)
      or private.crm_contact_locked(v.cpf) then raise exception 'customer has history; archive instead' using errcode = '55000'; end if;
    delete from public.customers where id = v.id;
  elsif p_action in ('archive','restore') then
    update public.customers set archived_at = case when p_action = 'archive' then coalesce(archived_at,now()) else null end where id = v.id;
  else raise exception 'invalid action' using errcode = '22023'; end if;
  insert into public.audit_events(store_id, actor_id, event_type, details)
    values (v.store_id, (select auth.uid()), 'customer.' || p_action, jsonb_build_object('customer_id',v.id));
end; $$;

create function public.update_customer_reference(p_id uuid, p_customer_id uuid, p_name text, p_phone text, p_relation text)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.customers;
begin
  select * into v from public.customers where id = p_customer_id and private.crm_can_customer(id) for update;
  if not found or not private.crm_can_manage(v.store_id) then raise exception 'customer access denied' using errcode = '42501'; end if;
  update public.customer_references set name = trim(p_name), phone = p_phone, relation = p_relation where id = p_id and customer_id = v.id and store_id = v.store_id;
  if not found then raise exception 'reference not found' using errcode = 'P0002'; end if;
  insert into public.audit_events(store_id, actor_id, event_type, details)
    values (v.store_id, (select auth.uid()), 'customer.reference_updated', jsonb_build_object('customer_id',v.id,'reference_id',p_id));
end; $$;

-- Keep the existing analysis lock; archival metadata alone never changes the analysed registration.
create or replace function private.lock_customer_under_review()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) = 'service_role' then return new; end if;
  if (to_jsonb(new) - 'archived_at' - 'updated_at') = (to_jsonb(old) - 'archived_at' - 'updated_at') then return new; end if;
  if exists (select 1 from public.applications a where a.customer_id = old.id and (a.status in ('submitted','in_review')
      or (a.status = 'approved' and exists (select 1 from public.application_decisions d where d.application_id = a.id and d.action = 'approved'
        and d.valid_until >= (now() at time zone 'America/Sao_Paulo')::date and d.created_at = (select max(d2.created_at) from public.application_decisions d2 where d2.application_id = a.id))))) then
    raise exception 'customer has a request under review or approved' using errcode = '55000';
  end if;
  return new;
end; $$;

create function private.crm_application_state_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.discarded_at is not null and new.discarded_at is not null then
    raise exception 'restore discarded draft first' using errcode = '55000';
  end if;
  if new.archived_at is not null and new.status not in ('rejected','cancelled','sale_completed') then
    raise exception 'only closed applications can be archived' using errcode = '55000';
  end if;
  if new.discarded_at is not null and (new.status <> 'draft' or new.submitted_at is not null) then
    raise exception 'only unused drafts can be discarded' using errcode = '55000';
  end if;
  return new;
end; $$;
revoke all on function private.crm_application_state_guard() from public, anon, authenticated;
create trigger applications_crm_state_guard before insert or update on public.applications for each row execute function private.crm_application_state_guard();

create function public.manage_application_record(p_id uuid, p_action text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v public.applications; v_id uuid := p_id;
begin
  select * into v from public.applications where id = p_id and private.crm_can_application(id) for update;
  if not found or not private.crm_can_manage(v.store_id) then raise exception 'application access denied' using errcode = '42501'; end if;
  if p_action in ('archive','restore') then
    if v.status not in ('rejected','cancelled','sale_completed') then raise exception 'only closed applications can be archived' using errcode = '55000'; end if;
    update public.applications set archived_at = case when p_action = 'archive' then coalesce(archived_at,now()) else null end where id = p_id;
  elsif p_action in ('discard','recover') then
    if (select private.current_store_id()) is distinct from v.store_id or not (select private.store_can('vender')) then raise exception 'store selling access required' using errcode = '42501'; end if;
    if v.status <> 'draft' or v.submitted_at is not null or exists (select 1 from public.application_decisions where application_id = p_id)
      or exists (select 1 from public.application_documents where application_id = p_id) or exists (select 1 from public.sales where application_id = p_id) then
      raise exception 'draft has submitted history' using errcode = '55000'; end if;
    if p_action = 'discard' and v.discarded_at is not null then return p_id; end if;
    update public.applications set discarded_at = case when p_action = 'discard' then now() else null end where id = p_id;
  elsif p_action = 'duplicate' then
    if (select private.current_store_id()) is distinct from v.store_id or not (select private.store_can('vender')) then raise exception 'store selling access required' using errcode = '42501'; end if;
    perform 1 from public.customers where id = v.customer_id and archived_at is null and private.crm_can_customer(id) for key share;
    if not found then raise exception 'restore customer first' using errcode = '55000'; end if;
    insert into public.applications (store_id, customer_id, request_key, proposed_sale_amount_cents, proposed_entry_cents,
      proposed_installment_count, proposed_installment_cents, proposed_payment_frequency, proposed_first_due_on, sale_description, created_by, consent_at, customer_waiting)
    values (v.store_id, v.customer_id, gen_random_uuid(), v.proposed_sale_amount_cents, v.proposed_entry_cents, v.proposed_installment_count,
      v.proposed_installment_cents, v.proposed_payment_frequency, greatest(v.proposed_first_due_on,(now() at time zone 'America/Sao_Paulo')::date),
      v.sale_description, (select auth.uid()), null, false) returning id into v_id;
  else raise exception 'invalid action' using errcode = '22023'; end if;
  insert into public.audit_events(store_id, actor_id, application_id, event_type, details)
    values (v.store_id, (select auth.uid()), p_id, 'application.' || p_action, jsonb_build_object('new_application_id',v_id));
  return v_id;
end; $$;

create function public.manage_catalog_product(p_id uuid, p_action text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v public.store_products; v_id uuid := p_id;
begin
  if not (select private.is_store_admin()) then raise exception 'store admin required' using errcode = '42501'; end if;
  select * into v from public.store_products where id = p_id and store_id = (select private.current_store_id()) for update;
  if not found then raise exception 'product access denied' using errcode = '42501'; end if;
  if p_action = 'delete' then
    if v.stock_qty <> 0 or exists(select 1 from public.applications where product_id = p_id)
      or exists(select 1 from public.stock_movements where product_id = p_id)
      or exists(select 1 from public.product_variants where product_id = p_id and stock_qty <> 0) then
      raise exception 'product has history; deactivate instead' using errcode = '55000'; end if;
    delete from public.product_variants where product_id = p_id;
    delete from public.store_products where id = p_id;
  elsif p_action = 'duplicate' then
    insert into public.store_products (store_id, name, price_cents, entry_cents, installment_count, payment_frequency, active, created_by,
      kind, niche, category, brand, description, cost_cents, unit, attributes, track_stock, min_stock)
    values (v.store_id, left(v.name,110) || ' (cópia)', v.price_cents, v.entry_cents, v.installment_count, v.payment_frequency, false, (select auth.uid()),
      v.kind, v.niche, v.category, v.brand, v.description, v.cost_cents, v.unit, v.attributes, v.track_stock, v.min_stock) returning id into v_id;
    insert into public.product_variants(store_id, product_id, attributes, price_cents, active)
      select store_id, v_id, attributes, price_cents, true from public.product_variants where product_id = p_id and active;
  else raise exception 'invalid action' using errcode = '22023'; end if;
  insert into public.audit_events(store_id, actor_id, event_type, details)
    values (v.store_id, (select auth.uid()), 'product.' || p_action, jsonb_build_object('product_id',p_id,'new_product_id',v_id));
  return v_id;
end; $$;

create function public.reverse_stock_movement(p_id uuid, p_reason text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v public.stock_movements; v_qty integer; v_new integer;
begin
  if not (select private.store_can('vender')) or (select private.current_store_id()) is null then raise exception 'store selling access required' using errcode = '42501'; end if;
  -- Product first, as in sale/adjust_stock; then movement. All stock writers serialize on this product.
  perform 1 from public.store_products p where p.id = (select m.product_id from public.stock_movements m where m.id = p_id and m.store_id = (select private.current_store_id())) for update;
  select * into v from public.stock_movements where id = p_id and store_id = (select private.current_store_id()) for update;
  if not found then raise exception 'movement access denied' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason,''))) not between 3 and 250 then raise exception 'reason required' using errcode = '22023'; end if;
  if v.sale_id is not null or v.reversal_of is not null or exists(select 1 from public.stock_movements where reversal_of = v.id) then
    raise exception 'movement cannot be reversed' using errcode = '55000'; end if;
  if v.variant_id is null then select stock_qty into v_qty from public.store_products where id = v.product_id;
  else select stock_qty into v_qty from public.product_variants where id = v.variant_id for update; end if;
  v_new := v_qty - v.delta;
  if v_new < 0 or v_new > 1000000 then raise exception 'reversal would invalidate stock balance' using errcode = '22023'; end if;
  if v.variant_id is null then update public.store_products set stock_qty = v_new, updated_at = now() where id = v.product_id;
  else update public.product_variants set stock_qty = v_new where id = v.variant_id; end if;
  insert into public.stock_movements(store_id,product_id,variant_id,delta,reason,note,created_by,reversal_of)
    values (v.store_id,v.product_id,v.variant_id,-v.delta,'ajuste','Estorno: ' || trim(p_reason),(select auth.uid()),v.id);
  insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v.store_id,(select auth.uid()),'stock.reversed',jsonb_build_object('movement_id',v.id,'delta',-v.delta,'stock_qty',v_new,'reason',trim(p_reason)));
  return v_new;
end; $$;

revoke all on function public.customer_contact_locked(uuid), public.save_customer_registration(uuid,uuid,jsonb),
  public.manage_customer_registration(uuid,text), public.update_customer_reference(uuid,uuid,text,text,text),
  public.manage_application_record(uuid,text), public.manage_catalog_product(uuid,text), public.reverse_stock_movement(uuid,text) from public, anon;
grant execute on function public.customer_contact_locked(uuid), public.save_customer_registration(uuid,uuid,jsonb),
  public.manage_customer_registration(uuid,text), public.update_customer_reference(uuid,uuid,text,text,text),
  public.manage_application_record(uuid,text), public.manage_catalog_product(uuid,text), public.reverse_stock_movement(uuid,text) to authenticated;

create or replace function public.store_customer_list(
  p_store_id uuid,
  p_query text default '',
  p_filter text default '',
  p_neighborhood text default '',
  p_min_spent_cents bigint default null,
  p_page integer default 1,
  p_page_size integer default 50
)
returns table (
  id uuid, full_name text, cpf text, phone text, neighborhood text, city text, created_at timestamptz, birth_date date,
  purchase_count integer, spent_cents bigint, is_late boolean, last_status text, last_at timestamptz, application_count integer,
  total_count bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with params as (
    select (now() at time zone 'America/Sao_Paulo')::date as today,
           lower(trim(coalesce(p_query, ''))) as q,
           regexp_replace(coalesce(p_query, ''), '\D', '', 'g') as digits,
           lower(trim(coalesce(p_neighborhood, ''))) as hood,
           greatest(1, least(coalesce(p_page_size, 50), 200)) as size,
           greatest(1, coalesce(p_page, 1)) as page
  ),
  base as (
    select c.*
    from public.customers c, params p
    where c.store_id = p_store_id
      and ((p_filter = 'arquivados' and c.archived_at is not null) or (coalesce(p_filter,'') <> 'arquivados' and
        (c.archived_at is null or exists (select 1 from public.sales s join public.applications a on a.id = s.application_id
          where a.customer_id = c.id and s.status = 'active'
            and ((s.entry_cents > 0 and s.entry_status = 'pending')
              or exists (select 1 from public.installments i where i.sale_id = s.id and i.status not in ('paid','cancelled'))
              or exists (select 1 from public.agreements ag join public.agreement_installments ai on ai.agreement_id = ag.id
                where ag.sale_id = s.id and ag.status = 'active' and ai.status not in ('paid','cancelled')))))))
      and (p.q = '' or lower(c.full_name) like '%' || p.q || '%'
           or (length(p.digits) >= 3 and (c.cpf like '%' || p.digits || '%' or c.phone like '%' || p.digits || '%')))
      and (p.hood = '' or lower(trim(coalesce(c.neighborhood, ''))) = p.hood)
  ),
  apps as (
    select a.customer_id, count(*)::integer as application_count, max(a.created_at) as last_at,
           (array_agg(a.status order by a.created_at desc))[1] as last_status
    from public.applications a
    where a.customer_id in (select b.id from base b)
    group by a.customer_id
  ),
  purchases as (
    select a.customer_id, count(*)::integer as purchase_count,
           coalesce(sum(s.sale_amount_cents) filter (where s.status <> 'cancelled'), 0)::bigint as spent_cents,
           bool_or(exists (select 1 from public.installments i, params p
                           where i.sale_id = s.id and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.due_on < p.today)) as is_late
    from public.sales s
    join public.applications a on a.id = s.application_id
    where a.customer_id in (select b.id from base b)
    group by a.customer_id
  ),
  filtered as (
    select b.id, b.full_name, b.cpf, b.phone, b.neighborhood, b.city, b.created_at, b.birth_date,
           coalesce(pu.purchase_count, 0) as purchase_count, coalesce(pu.spent_cents, 0)::bigint as spent_cents,
           coalesce(pu.is_late, false) as is_late, ap.last_status, ap.last_at, coalesce(ap.application_count, 0) as application_count
    from base b
    cross join params p
    left join apps ap on ap.customer_id = b.id
    left join purchases pu on pu.customer_id = b.id
    where (coalesce(p_filter, '') in ('','arquivados')
           or (p_filter = 'atraso' and coalesce(pu.is_late, false))
           or (p_filter = 'recorrentes' and coalesce(pu.purchase_count, 0) >= 2)
           or (p_filter = 'aniversario' and extract(month from b.birth_date) = extract(month from p.today))
           or (p_filter = 'inativos' and coalesce(ap.last_at, b.created_at) < (p.today - interval '6 months'))
           or (p_filter = 'aniversario_hoje' and extract(month from b.birth_date) = extract(month from p.today)
               and extract(day from b.birth_date) = extract(day from p.today))
           or (p_filter = 'lembretes' and exists (select 1 from public.store_customer_notes n
               where n.customer_id = b.id and n.store_id = b.store_id and not n.done and n.remind_on is not null)))
      and (p_min_spent_cents is null or coalesce(pu.spent_cents, 0) >= p_min_spent_cents)
  )
  select f.*, count(*) over () as total_count
  from filtered f, params p
  order by f.full_name
  offset (select (p.page - 1) * p.size from params p) limit (select p.size from params p);
$$;
