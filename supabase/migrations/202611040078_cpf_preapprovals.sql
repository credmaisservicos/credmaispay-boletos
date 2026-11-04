-- Pre-approved credit per CPF: an offer granted by a credit operator (a person), shown to stores and to the
-- customer. It is never a decision: every purchase still goes through the normal human analysis (or the
-- unchanged auto_approve_application rules). Nothing is blocked, scored or approved because of it.
-- At most one non-revoked grant per CPF; a new grant revokes the previous one. Stores never read the table:
-- they get only amount, installment cap and validity through the functions below.

create table public.cpf_preapprovals (
  id uuid primary key default gen_random_uuid(),
  cpf text not null check (cpf ~ '^\d{11}$'),
  amount_cents bigint not null check (amount_cents between 100 and 100000000),
  max_installments smallint check (max_installments is null or max_installments between 1 and 24),
  valid_until date not null,
  note text check (note is null or length(note) <= 300),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null
);
create unique index cpf_preapprovals_one_open on public.cpf_preapprovals (cpf) where revoked_at is null;
create index cpf_preapprovals_open_valid on public.cpf_preapprovals (valid_until) where revoked_at is null;
create index cpf_preapprovals_created on public.cpf_preapprovals (created_at desc);

alter table public.cpf_preapprovals enable row level security;
revoke all on public.cpf_preapprovals from anon, authenticated;
grant select on public.cpf_preapprovals to authenticated;
-- Operators read; writes only through the functions below (credit role checked there).
create policy cpf_preapprovals_operator_read on public.cpf_preapprovals for select to authenticated using ((select private.is_operator()));

create function public.grant_cpf_preapproval(p_cpf text, p_amount_cents bigint, p_max_installments integer, p_valid_until date, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_id uuid;
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not private.valid_cpf(v_cpf) then raise exception 'invalid cpf' using errcode = '22023'; end if;
  if p_amount_cents is null or p_amount_cents not between 100 and 100000000 then raise exception 'invalid amount' using errcode = '22023'; end if;
  if p_max_installments is not null and p_max_installments not between 1 and 24 then raise exception 'invalid installments' using errcode = '22023'; end if;
  if p_valid_until is null or p_valid_until < v_today or p_valid_until > v_today + 366 then raise exception 'invalid validity' using errcode = '22023'; end if;
  if length(coalesce(p_note, '')) > 300 then raise exception 'invalid note' using errcode = '22023'; end if;
  update public.cpf_preapprovals set revoked_at = now(), revoked_by = (select auth.uid()) where cpf = v_cpf and revoked_at is null;
  insert into public.cpf_preapprovals (cpf, amount_cents, max_installments, valid_until, note, created_by)
  values (v_cpf, p_amount_cents, p_max_installments, p_valid_until, nullif(trim(coalesce(p_note, '')), ''), (select auth.uid()))
  returning id into v_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (null, (select auth.uid()), 'preapproval.granted', jsonb_build_object('preapproval_id', v_id, 'cpf_end', right(v_cpf, 4), 'amount_cents', p_amount_cents,
    'max_installments', p_max_installments, 'valid_until', p_valid_until));
  return v_id;
end; $$;
revoke all on function public.grant_cpf_preapproval(text, bigint, integer, date, text) from public, anon;
grant execute on function public.grant_cpf_preapproval(text, bigint, integer, date, text) to authenticated;

create function public.revoke_cpf_preapproval(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_cpf text;
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  update public.cpf_preapprovals set revoked_at = now(), revoked_by = (select auth.uid()) where id = p_id and revoked_at is null returning cpf into v_cpf;
  if v_cpf is null then raise exception 'preapproval not found' using errcode = '22023'; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (null, (select auth.uid()), 'preapproval.revoked', jsonb_build_object('preapproval_id', p_id, 'cpf_end', right(v_cpf, 4)));
end; $$;
revoke all on function public.revoke_cpf_preapproval(uuid) from public, anon;
grant execute on function public.revoke_cpf_preapproval(uuid) to authenticated;

-- Operator list, filtered and paged in the database. SECURITY INVOKER: the operator read policies apply.
-- p_filter: 'active' (default), 'expiring' (active, ends within 7 days) or 'history' (revoked or expired).
create function public.operator_preapproval_list(p_query text default '', p_filter text default 'active', p_page integer default 1, p_page_size integer default 50)
returns table (id uuid, cpf text, full_name text, amount_cents bigint, max_installments smallint, valid_until date, note text,
  created_at timestamptz, revoked_at timestamptz, total_count bigint)
language sql stable security invoker set search_path = '' as $$
  with params as (
    select (now() at time zone 'America/Sao_Paulo')::date as today,
           lower(trim(coalesce(p_query, ''))) as q,
           regexp_replace(coalesce(p_query, ''), '\D', '', 'g') as digits,
           greatest(1, least(coalesce(p_page_size, 50), 200)) as size,
           greatest(1, coalesce(p_page, 1)) as page
  ),
  base as (
    select p.*, (select c.full_name from public.customers c where c.cpf = p.cpf order by c.created_at limit 1) as full_name
    from public.cpf_preapprovals p, params x
    where case coalesce(p_filter, 'active')
            when 'expiring' then p.revoked_at is null and p.valid_until between x.today and x.today + 7
            when 'history' then p.revoked_at is not null or p.valid_until < x.today
            else p.revoked_at is null and p.valid_until >= x.today end
  ),
  filtered as (
    select r.* from base r, params x
    where x.q = '' or lower(coalesce(r.full_name, '')) like '%' || x.q || '%' or (length(x.digits) >= 3 and r.cpf like '%' || x.digits || '%')
  )
  select f.id, f.cpf, f.full_name, f.amount_cents, f.max_installments, f.valid_until, f.note, f.created_at, f.revoked_at, count(*) over () as total_count
  from filtered f
  order by case when coalesce(p_filter, 'active') = 'history' then null else f.valid_until end, f.created_at desc
  offset (select (page - 1) * size from params) limit (select size from params);
$$;
revoke all on function public.operator_preapproval_list(text, text, integer, integer) from public, anon;
grant execute on function public.operator_preapproval_list(text, text, integer, integer) to authenticated;

-- Store: the active offer for a CPF (amount, installment cap, validity only). Audited and rate limited like store_cpf_lookup.
create function public.store_cpf_preapproval(p_cpf text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if not private.valid_cpf(v_cpf) then return null; end if;
  if (select count(*) from public.audit_events where actor_id = (select auth.uid()) and event_type = 'cpf.preapproval_lookup' and created_at > now() - interval '1 hour') >= 120 then
    return null;
  end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'cpf.preapproval_lookup', jsonb_build_object('cpf_end', right(v_cpf, 4)));
  return (select jsonb_build_object('amount_cents', p.amount_cents, 'max_installments', p.max_installments, 'valid_until', p.valid_until)
    from public.cpf_preapprovals p where p.cpf = v_cpf and p.revoked_at is null and p.valid_until >= v_today);
end; $$;
revoke all on function public.store_cpf_preapproval(text) from public, anon;
grant execute on function public.store_cpf_preapproval(text) to authenticated;

-- Store: active offers for its own customers (repurchase list), at most 500 ids per call.
create function public.store_customer_preapprovals(p_customer_ids uuid[])
returns table (customer_id uuid, amount_cents bigint, max_installments smallint, valid_until date)
language plpgsql stable security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if coalesce(cardinality(p_customer_ids), 0) > 500 then raise exception 'too many customers' using errcode = '22023'; end if;
  return query
    select c.id, p.amount_cents, p.max_installments, p.valid_until
    from public.customers c
    join public.cpf_preapprovals p on p.cpf = c.cpf and p.revoked_at is null and p.valid_until >= (now() at time zone 'America/Sao_Paulo')::date
    where c.store_id = v_store and c.id = any (p_customer_ids);
end; $$;
revoke all on function public.store_customer_preapprovals(uuid[]) from public, anon;
grant execute on function public.store_customer_preapprovals(uuid[]) to authenticated;

-- Customer app: the signed-in customer's active offer, or null.
create function public.customer_preapproval(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return (select jsonb_build_object('amount_cents', p.amount_cents, 'max_installments', p.max_installments, 'valid_until', p.valid_until)
    from public.cpf_preapprovals p where p.cpf = v_cpf and p.revoked_at is null and p.valid_until >= (now() at time zone 'America/Sao_Paulo')::date);
end; $$;
revoke all on function public.customer_preapproval(text) from public;
grant execute on function public.customer_preapproval(text) to anon, authenticated;
