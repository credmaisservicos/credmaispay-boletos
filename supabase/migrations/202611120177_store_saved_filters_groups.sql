-- Store panel batch 4B: saved filters on the store lists, customer tags as groups, store logo.
-- Apply before the app version that uses it (the pages call store_saved_filters, store_customer_tag,
-- set_store_logo and the new p_tag argument of store_customer_list).

-- Saved filters ---------------------------------------------------------------------------------
-- Each store member keeps named shortcuts of the requests and customers lists. A row is private to its
-- owner and to the store it was saved in (a member with branches sees only the current store's ones).
-- The query holds only the keys the list page understands (validated by the server action).
create table public.store_saved_filters (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  user_id uuid not null references auth.users (id) on delete cascade,
  scope text not null check (scope in ('solicitacoes', 'clientes')),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  query text not null check (char_length(query) between 1 and 300),
  created_at timestamptz not null default now(),
  unique (user_id, store_id, scope, name)
);
create index store_saved_filters_store_idx on public.store_saved_filters (store_id);

alter table public.store_saved_filters enable row level security;
revoke all on public.store_saved_filters from public, anon, authenticated;
grant select, insert, delete on public.store_saved_filters to authenticated;

create policy store_saved_filters_read on public.store_saved_filters for select to authenticated
  using (user_id = (select auth.uid()) and store_id = (select private.current_store_id()));
create policy store_saved_filters_insert on public.store_saved_filters for insert to authenticated
  with check (user_id = (select auth.uid()) and store_id = (select private.current_store_id()));
create policy store_saved_filters_delete on public.store_saved_filters for delete to authenticated
  using (user_id = (select auth.uid()) and store_id = (select private.current_store_id()));

-- At most 12 per member, store and list, checked in the database so a second tab cannot pass the limit.
create function private.limit_store_saved_filters()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('store_saved_filters:' || new.user_id::text || ':' || new.store_id::text || ':' || new.scope));
  if (select count(*) from public.store_saved_filters
      where user_id = new.user_id and store_id = new.store_id and scope = new.scope) >= 12 then
    raise exception 'too many saved filters' using errcode = '22023';
  end if;
  return new;
end; $$;
revoke all on function private.limit_store_saved_filters() from public, anon, authenticated;

create trigger store_saved_filters_limit before insert on public.store_saved_filters
  for each row execute function private.limit_store_saved_filters();

-- Customer tags ---------------------------------------------------------------------------------
-- store_customer_tags already exists (one row per store and customer, tags text[] and favorite). It
-- becomes read-only for the API: writes go through store_customer_tag(), which checks the staff
-- permission (vender + clientes), that the customer belongs to the current store, the tag format
-- (1 to 24 characters, lower case, single spaces) and at most 8 tags per customer. Legacy rows (up to
-- 10 tags of up to 30 characters) stay readable and their tags can still be removed.
drop policy store_customer_tags_all on public.store_customer_tags;
revoke insert, update, delete on public.store_customer_tags from authenticated;
create policy store_customer_tags_read on public.store_customer_tags for select to authenticated
  using (store_id = (select private.current_store_id()));

-- The customer must belong to the row's store. NOT VALID: enforced for new rows, old rows untouched.
alter table public.store_customer_tags add constraint store_customer_tags_customer_same_store
  foreign key (customer_id, store_id) references public.customers (id, store_id) not valid;

create function public.store_customer_tag(p_customer_id uuid, p_action text, p_tag text default null)
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  -- Same normalization as normalizeCustomerTag() in src/lib/store/customer-tags.ts.
  v_tag text := lower(regexp_replace(btrim(coalesce(p_tag, '')), '\s+', ' ', 'g'));
  v_tags text[];
begin
  if v_store is null or not ((select private.store_can('vender')) and (select private.store_can('clientes'))) then
    raise exception 'customer access denied' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('add', 'remove', 'favorite', 'unfavorite') then
    raise exception 'invalid action' using errcode = '22023';
  end if;
  if (p_action = 'add' and char_length(v_tag) not between 1 and 24)
    or (p_action = 'remove' and char_length(v_tag) not between 1 and 30)
    or (p_action in ('add', 'remove') and v_tag ~ '[[:cntrl:]]') then
    raise exception 'invalid tag' using errcode = '22023';
  end if;
  if not exists (select 1 from public.customers c where c.id = p_customer_id and c.store_id = v_store) then
    raise exception 'customer access denied' using errcode = '42501';
  end if;

  -- Only adding creates the row (an empty row would block deleting the customer, see manage_customer_registration).
  if p_action in ('add', 'favorite') then
    insert into public.store_customer_tags (store_id, customer_id) values (v_store, p_customer_id)
      on conflict (store_id, customer_id) do nothing;
  end if;
  select t.tags into v_tags from public.store_customer_tags t
    where t.store_id = v_store and t.customer_id = p_customer_id for update;
  if not found then return '{}'::text[]; end if;

  if p_action = 'add' and not (v_tag = any (v_tags)) then
    if cardinality(v_tags) >= 8 then raise exception 'too many tags' using errcode = '22023'; end if;
    v_tags := v_tags || v_tag;
  elsif p_action = 'remove' then
    v_tags := array_remove(v_tags, v_tag);
  end if;

  update public.store_customer_tags t
  set tags = v_tags,
      favorite = case p_action when 'favorite' then true when 'unfavorite' then false else t.favorite end,
      updated_at = now()
  where t.store_id = v_store and t.customer_id = p_customer_id;
  return v_tags;
end; $$;
revoke all on function public.store_customer_tag(uuid, text, text) from public, anon;
grant execute on function public.store_customer_tag(uuid, text, text) to authenticated;

-- Customer list: same function as 202611060119 plus p_tag (customers with that tag in this store).
-- Recreated (not overloaded) so PostgREST keeps a single candidate; callers without p_tag keep working.
drop function public.store_customer_list(uuid, text, text, text, bigint, integer, integer);
create function public.store_customer_list(
  p_store_id uuid,
  p_query text default '',
  p_filter text default '',
  p_neighborhood text default '',
  p_min_spent_cents bigint default null,
  p_page integer default 1,
  p_page_size integer default 50,
  p_tag text default ''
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
           lower(regexp_replace(btrim(coalesce(p_tag, '')), '\s+', ' ', 'g')) as tag,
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
      and (p.tag = '' or exists (select 1 from public.store_customer_tags t
           where t.store_id = c.store_id and t.customer_id = c.id and p.tag = any (t.tags)))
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
revoke all on function public.store_customer_list(uuid, text, text, text, bigint, integer, integer, text) from public, anon;
grant execute on function public.store_customer_list(uuid, text, text, text, bigint, integer, integer, text) to authenticated;

-- Store logo ------------------------------------------------------------------------------------
-- The store-logos bucket (public read, png/jpeg/webp, 2 MB) and its insert/delete policies come from
-- 202610310002: only the store admin writes, only in the folder of the current store. Logos are public
-- by design (a store's brand is not sensitive). Each upload gets a new name (<store_id>/logo-<ms>.<ext>)
-- so caches never show the old one; this function points the store at it and returns the previous path
-- for the server action to delete.
create function public.set_store_logo(p_path text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_old text;
begin
  if v_store is null or not (select private.is_store_admin()) then
    raise exception 'store administrator access required' using errcode = '42501';
  end if;
  if p_path is not null and p_path !~ ('^' || v_store::text || '/logo-[0-9]{13}\.(png|jpg|webp)$') then
    raise exception 'invalid logo path' using errcode = '22023';
  end if;
  select s.logo_path into v_old from public.stores s where s.id = v_store for update;
  update public.stores set logo_path = p_path where id = v_store;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'store.logo_updated', jsonb_build_object('removed', p_path is null));
  return v_old;
end; $$;
revoke all on function public.set_store_logo(text) from public, anon;
grant execute on function public.set_store_logo(text) to authenticated;
