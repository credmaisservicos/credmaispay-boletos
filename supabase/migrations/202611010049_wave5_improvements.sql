-- Wave 5: customer reference contacts (store), announcements from CredMaisPay to customers (app),
-- customer contact preferences (app), invalid contacts list (operator).

-- ---------------------------------------------------------------------------------------------
-- Reference contacts of a customer, kept per store (separate table: the customer row is locked
-- while an application is under analysis). Operators can read all of them.
create table public.customer_references (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  customer_id uuid not null references public.customers(id),
  name text not null check (length(trim(name)) between 2 and 120),
  phone text not null check (phone ~ '^[0-9]{10,11}$'),
  relation text not null check (relation in ('familiar', 'conjuge', 'amigo', 'trabalho', 'vizinho', 'outro')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index customer_references_idx on public.customer_references (customer_id, created_at);
alter table public.customer_references enable row level security;
revoke all on public.customer_references from anon, authenticated;
grant select, insert, delete on public.customer_references to authenticated;
create policy customer_references_read on public.customer_references for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));
create policy customer_references_insert on public.customer_references for insert to authenticated
  with check (store_id = (select private.current_store_id()) and created_by = (select auth.uid())
    and exists (select 1 from public.customers c where c.id = customer_id and c.store_id = (select private.current_store_id())));
create policy customer_references_delete on public.customer_references for delete to authenticated
  using (store_id = (select private.current_store_id()));

-- ---------------------------------------------------------------------------------------------
-- Announcements from CredMaisPay shown in the customer app (operators write, customers read by RPC).
create table public.customer_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 3 and 120),
  body text not null check (length(trim(body)) between 3 and 1500),
  tone text not null default 'info' check (tone in ('info', 'aviso', 'promo')),
  visible_from timestamptz not null default now(),
  visible_until timestamptz,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  check (visible_until is null or visible_until > visible_from)
);
alter table public.customer_announcements enable row level security;
revoke all on public.customer_announcements from anon, authenticated;
grant select, insert, delete on public.customer_announcements to authenticated;
create policy customer_announcements_read on public.customer_announcements for select to authenticated using ((select private.is_operator()));
create policy customer_announcements_insert on public.customer_announcements for insert to authenticated
  with check ((select private.operator_can('settings')) and created_by = (select auth.uid()));
create policy customer_announcements_delete on public.customer_announcements for delete to authenticated using ((select private.operator_can('settings')));

create or replace function public.customer_announcements_list(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'body', a.body, 'tone', a.tone, 'visible_from', a.visible_from) order by a.visible_from desc)
    from (select * from public.customer_announcements where visible_from <= now() and (visible_until is null or visible_until > now()) order by visible_from desc limit 20) a), '[]'::jsonb);
end; $$;
revoke all on function public.customer_announcements_list(text) from public;
grant execute on function public.customer_announcements_list(text) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Customer contact preferences: the customer may stop WhatsApp or e-mail messages (stored as opt-outs,
-- which the collection and reminder senders already respect). The 'all' channel stays operator-only.
create or replace function public.customer_contact_prefs(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return jsonb_build_object(
    'whatsapp', not exists (select 1 from public.contact_optouts where cpf = v_cpf and channel in ('whatsapp', 'all')),
    'email', not exists (select 1 from public.contact_optouts where cpf = v_cpf and channel in ('email', 'all')),
    'blocked_all', exists (select 1 from public.contact_optouts where cpf = v_cpf and channel = 'all'));
end; $$;
revoke all on function public.customer_contact_prefs(text) from public;
grant execute on function public.customer_contact_prefs(text) to anon, authenticated;

create or replace function public.customer_set_contact_pref(p_token text, p_channel text, p_allowed boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return 'invalid_session'; end if;
  if p_channel not in ('whatsapp', 'email') or p_allowed is null then return 'invalid'; end if;
  if p_allowed then
    delete from public.contact_optouts where cpf = v_cpf and channel = p_channel;
  else
    insert into public.contact_optouts (cpf, channel, reason) values (v_cpf, p_channel, 'Pedido pelo cliente no app')
    on conflict (cpf, channel) do nothing;
  end if;
  return 'ok';
end; $$;
revoke all on function public.customer_set_contact_pref(text, text, boolean) from public;
grant execute on function public.customer_set_contact_pref(text, text, boolean) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Operator: customers whose phone or e-mail can't be used (placeholder e-mail, short phone).
create or replace function public.operator_invalid_contacts()
returns table (customer_id uuid, cpf text, full_name text, phone text, email text, store_name text, problems text[])
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
    select c.id, c.cpf, c.full_name, c.phone, c.email, s.name,
      array_remove(array[
        case when length(regexp_replace(c.phone, '\D', '', 'g')) not between 10 and 11 then 'telefone' end,
        case when length(regexp_replace(c.phone, '\D', '', 'g')) = 11 and substr(regexp_replace(c.phone, '\D', '', 'g'), 3, 1) <> '9' then 'celular' end,
        case when c.email like '%@cliente.invalid' or c.email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then 'email' end], null)
    from public.customers c join public.stores s on s.id = c.store_id
    where s.slug not like 'loja-teste-qa-%'
      and (length(regexp_replace(c.phone, '\D', '', 'g')) not between 10 and 11
        or (length(regexp_replace(c.phone, '\D', '', 'g')) = 11 and substr(regexp_replace(c.phone, '\D', '', 'g'), 3, 1) <> '9')
        or c.email like '%@cliente.invalid' or c.email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
    order by c.full_name limit 500;
end; $$;
revoke all on function public.operator_invalid_contacts() from public, anon;
grant execute on function public.operator_invalid_contacts() to authenticated;

-- Operator: this month's goal of each store next to what it sold (store health).
create or replace function public.operator_store_goals(p_month date)
returns table (store_id uuid, target_cents bigint, sold_cents bigint)
language plpgsql stable security definer set search_path = '' as $$
declare v_month date := date_trunc('month', coalesce(p_month, current_date))::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
    select g.store_id, g.target_cents,
      coalesce((select sum(sa.sale_amount_cents)::bigint from public.sales sa where sa.store_id = g.store_id and sa.status <> 'cancelled'
        and sa.created_at >= v_month and sa.created_at < (v_month + interval '1 month')), 0)
    from public.store_goals g where g.month = v_month and g.user_id is null;
end; $$;
revoke all on function public.operator_store_goals(date) from public, anon;
grant execute on function public.operator_store_goals(date) to authenticated;
