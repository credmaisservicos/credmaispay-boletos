-- Push timing belongs to the CPF, across devices and stores; customer RPCs always resolve it from a session.
-- Missing preference rows retain the existing three-day reminder. WhatsApp/e-mail settings are unchanged.
create table public.customer_push_preferences (
  cpf text primary key check (cpf ~ '^\d{11}$'),
  days_before smallint not null default 3 check (days_before in (1, 3, 7)),
  updated_at timestamptz not null default now()
);

alter table public.customer_push_preferences enable row level security;
revoke all on public.customer_push_preferences from public, anon, authenticated;
grant select, insert, update on public.customer_push_preferences to service_role;
create policy customer_push_preferences_server on public.customer_push_preferences
  for all to service_role using (true) with check (true);

create function public.customer_push_prefs(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return jsonb_build_object(
    'days_before', coalesce((select p.days_before from public.customer_push_preferences p where p.cpf = v_cpf), 3),
    'blocked_all', exists (select 1 from public.contact_optouts o where o.cpf = v_cpf and o.channel = 'all'));
end; $$;
revoke all on function public.customer_push_prefs(text) from public, anon, authenticated;
grant execute on function public.customer_push_prefs(text) to anon, authenticated;

create function public.customer_set_push_pref(p_token text, p_days_before integer)
returns text language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return 'invalid_session'; end if;
  if p_days_before is null or p_days_before not in (1, 3, 7) then return 'invalid'; end if;
  insert into public.customer_push_preferences (cpf, days_before)
  values (v_cpf, p_days_before)
  on conflict (cpf) do update set days_before = excluded.days_before, updated_at = now();
  return 'ok';
end; $$;
revoke all on function public.customer_set_push_pref(text, integer) from public, anon, authenticated;
grant execute on function public.customer_set_push_pref(text, integer) to anon, authenticated;

alter table public.push_due_reminders drop constraint push_due_reminders_kind_check;
alter table public.push_due_reminders add constraint push_due_reminders_kind_check
  check (kind in ('due_1', 'due_3', 'due_7', 'due_today'));
-- A preference change must not send another advance reminder for an already claimed installment.
-- This also protects concurrent cron runs and preserves all existing due_3 claims.
create unique index push_due_reminders_advance_idx on public.push_due_reminders (installment_id)
  where kind <> 'due_today';

create or replace function public.claim_push_due_reminders(p_limit integer default 200)
returns table (cpf text, kind text, due_on date, amount_cents bigint, store_name text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  return query
    with due as (
      select i.id, c.cpf, case when i.due_on = v_today then 'due_today' else 'due_' || coalesce(pref.days_before, 3)::text end as kind,
        i.due_on, i.amount_cents, st.name
      from public.installments i
      join public.sales s on s.id = i.sale_id
      join public.applications a on a.id = s.application_id
      join public.customers c on c.id = a.customer_id
      join public.stores st on st.id = i.store_id
      left join public.customer_push_preferences pref on pref.cpf = c.cpf
      where i.due_on in (v_today, v_today + 1, v_today + 3, v_today + 7)
        and i.due_on in (v_today, v_today + coalesce(pref.days_before, 3)) and s.status = 'active'
        and i.status not in ('paid', 'cancelled') and i.agreement_id is null
        and exists (select 1 from public.push_subscriptions p where p.customer_cpf = c.cpf and p.area = 'customer')
        and not exists (select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel = 'all')
        and not exists (select 1 from public.push_due_reminders r where r.installment_id = i.id
          and ((i.due_on = v_today and r.kind = 'due_today') or (i.due_on <> v_today and r.kind <> 'due_today')))
      order by i.due_on, i.id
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
