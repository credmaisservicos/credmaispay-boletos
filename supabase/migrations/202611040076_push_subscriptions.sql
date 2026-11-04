-- Web Push: browser/installed-app subscriptions of the three panels. Staff and operators register their own
-- device (user_id, RLS); customers register through a token-checked RPC (customer_cpf, no direct table access).
-- Pushes are sent by the server (src/lib/push/send.ts) with the service role.

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  endpoint text not null unique check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  p256dh text not null check (length(p256dh) between 40 and 200),
  auth text not null check (length(auth) between 10 and 60),
  user_id uuid references auth.users(id) on delete cascade,
  customer_cpf text check (customer_cpf ~ '^\d{11}$'),
  area text not null check (area in ('store', 'operator', 'customer')),
  store_id uuid references public.stores(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_success_at timestamptz,
  failures integer not null default 0,
  check ((area = 'customer') = (customer_cpf is not null and user_id is null)),
  check (area = 'customer' or user_id is not null),
  check ((area = 'store') = (store_id is not null))
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id) where user_id is not null;
create index push_subscriptions_cpf_idx on public.push_subscriptions (customer_cpf) where customer_cpf is not null;

alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select, insert, delete on public.push_subscriptions to authenticated;
create policy push_subscriptions_own_read on public.push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));
create policy push_subscriptions_own_insert on public.push_subscriptions for insert to authenticated
  with check (
    user_id = (select auth.uid()) and customer_cpf is null
    and ((area = 'operator' and store_id is null and (select private.is_operator()))
      or (area = 'store' and store_id = (select private.current_store_id())))
  );
create policy push_subscriptions_own_delete on public.push_subscriptions for delete to authenticated
  using (user_id = (select auth.uid()));

-- Staff/operator: registers this device for the signed-in user. The area and store come from the membership,
-- never from the browser. A device that changes hands (same endpoint) moves to the new user.
create function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_store uuid := (select private.current_store_id());
  v_area text;
begin
  if v_user is null then raise exception 'session required' using errcode = '42501'; end if;
  if (select private.is_operator()) then v_area := 'operator'; v_store := null;
  elsif v_store is not null then v_area := 'store';
  else raise exception 'active membership required' using errcode = '42501'; end if;
  insert into public.push_subscriptions (endpoint, p256dh, auth, user_id, customer_cpf, area, store_id)
  values (p_endpoint, p_p256dh, p_auth, v_user, null, v_area, v_store)
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, user_id = excluded.user_id,
    customer_cpf = null, area = excluded.area, store_id = excluded.store_id, failures = 0;
end; $$;
revoke all on function public.push_subscribe(text, text, text) from public, anon;
grant execute on function public.push_subscribe(text, text, text) to authenticated;

-- Customer: same, checked by the customer session token.
create function public.customer_push_subscribe(p_token text, p_endpoint text, p_p256dh text, p_auth text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return false; end if;
  insert into public.push_subscriptions (endpoint, p256dh, auth, user_id, customer_cpf, area, store_id)
  values (p_endpoint, p_p256dh, p_auth, null, v_cpf, 'customer', null)
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, user_id = null,
    customer_cpf = excluded.customer_cpf, area = 'customer', store_id = null, failures = 0;
  return true;
end; $$;
revoke all on function public.customer_push_subscribe(text, text, text, text) from public;
grant execute on function public.customer_push_subscribe(text, text, text, text) to anon, authenticated;

create function public.customer_push_unsubscribe(p_token text, p_endpoint text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint and customer_cpf = v_cpf;
end; $$;
revoke all on function public.customer_push_unsubscribe(text, text) from public;
grant execute on function public.customer_push_unsubscribe(text, text) to anon, authenticated;

-- Due-date pushes to customers: each installment gets at most one "in 3 days" and one "today" push.
create table public.push_due_reminders (
  installment_id uuid not null references public.installments(id) on delete cascade,
  kind text not null check (kind in ('due_3', 'due_today')),
  created_at timestamptz not null default now(),
  primary key (installment_id, kind)
);
alter table public.push_due_reminders enable row level security;
revoke all on public.push_due_reminders from anon, authenticated;

-- Server only (cron): claims the open installments due today or in 3 days of customers with a push device,
-- respecting a full contact pause. Claimed rows are never returned again.
create function public.claim_push_due_reminders(p_limit integer default 200)
returns table (cpf text, kind text, due_on date, amount_cents bigint, store_name text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  return query
    with due as (
      select i.id, c.cpf, case when i.due_on = v_today then 'due_today' else 'due_3' end as kind, i.due_on, i.amount_cents, st.name
      from public.installments i
      join public.sales s on s.id = i.sale_id
      join public.applications a on a.id = s.application_id
      join public.customers c on c.id = a.customer_id
      join public.stores st on st.id = i.store_id
      where i.due_on in (v_today, v_today + 3) and s.status = 'active'
        and i.status not in ('paid', 'cancelled') and i.agreement_id is null
        and exists (select 1 from public.push_subscriptions p where p.customer_cpf = c.cpf)
        and not exists (select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel = 'all')
        and not exists (select 1 from public.push_due_reminders r where r.installment_id = i.id
          and r.kind = case when i.due_on = v_today then 'due_today' else 'due_3' end)
      limit greatest(1, least(coalesce(p_limit, 200), 1000))
    ), claimed as (
      insert into public.push_due_reminders (installment_id, kind)
      select due.id, due.kind from due on conflict do nothing
      returning installment_id, push_due_reminders.kind
    )
    select due.cpf, due.kind, due.due_on, due.amount_cents, due.name
    from due join claimed on claimed.installment_id = due.id and claimed.kind = due.kind;
end; $$;
revoke all on function public.claim_push_due_reminders(integer) from public, anon, authenticated;
grant execute on function public.claim_push_due_reminders(integer) to service_role;
