-- Store billing model (user decision, 2026-10-31): 30 days free after registration; then the store
-- pays a setup fee (R$ 99,90) and the monthly fee (R$ 99,90) starts on the same day, repeating every
-- month on that date. Replaces the charge on registration from migration 0011.

drop trigger stores_registration_fee on public.stores;
drop function private.create_store_registration_fee();

alter table public.platform_settings
  add column setup_fee_cents bigint not null default 9990 check (setup_fee_cents >= 0 and setup_fee_cents <= 10000000),
  add column trial_days smallint not null default 30 check (trial_days between 0 and 365);

-- reference_month now holds the start date of the billed period (anniversary billing), not the 1st.
alter table public.store_fees
  add column kind text not null default 'monthly' check (kind in ('setup', 'monthly'));
alter table public.store_fees drop constraint store_fees_reference_month_check;
alter table public.store_fees drop constraint store_fees_one_per_month;
alter table public.store_fees add constraint store_fees_one_per_period unique (store_id, kind, reference_month);
create unique index store_fees_one_setup on public.store_fees (store_id) where kind = 'setup';

-- Billing start of a store: registration date (Brazil time) + trial days.
create function private.store_billing_start(p_created_at timestamptz, p_trial_days integer)
returns date
language sql
immutable
set search_path = ''
as $$
  select (p_created_at at time zone 'America/Sao_Paulo')::date + coalesce(p_trial_days, 0);
$$;

-- Called daily by the notification cron. Idempotent:
--   * setup fee once, due on the billing start date;
--   * monthly fee for the current period: billing start + N whole months (<= today), due that day.
create or replace function public.generate_monthly_fees()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_settings public.platform_settings;
  v_setup integer := 0;
  v_monthly integer := 0;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_settings from public.platform_settings where singleton;

  if coalesce(v_settings.setup_fee_cents, 0) > 0 then
    insert into public.store_fees (store_id, kind, reference_month, amount_cents, due_on)
    select st.id, 'setup', b.start_on, v_settings.setup_fee_cents, b.start_on
    from public.stores st
    cross join lateral (select private.store_billing_start(st.created_at, v_settings.trial_days) as start_on) b
    where st.active and b.start_on <= v_today
    on conflict do nothing;
    get diagnostics v_setup = row_count;
  end if;

  if coalesce(v_settings.monthly_fee_cents, 0) > 0 then
    insert into public.store_fees (store_id, kind, reference_month, amount_cents, due_on)
    select st.id, 'monthly', p.period_start, v_settings.monthly_fee_cents, p.period_start
    from public.stores st
    cross join lateral (select private.store_billing_start(st.created_at, v_settings.trial_days) as start_on) b
    cross join lateral (
      select (b.start_on + make_interval(months =>
        (extract(year from age(v_today, b.start_on)) * 12 + extract(month from age(v_today, b.start_on)))::integer))::date as period_start
    ) p
    where st.active and b.start_on <= v_today
    on conflict do nothing;
    get diagnostics v_monthly = row_count;
  end if;

  return v_setup + v_monthly;
end;
$$;

-- Settings: commission, monthly fee, setup fee and trial days (the old due-day setting is unused).
drop function public.set_platform_fees(integer, bigint, integer);
create function public.set_platform_fees(p_commission_rate_bps integer, p_monthly_fee_cents bigint, p_setup_fee_cents bigint, p_trial_days integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_commission_rate_bps is null or p_commission_rate_bps not between 0 and 10000
    or p_monthly_fee_cents is null or p_monthly_fee_cents not between 0 and 10000000
    or p_setup_fee_cents is null or p_setup_fee_cents not between 0 and 10000000
    or p_trial_days is null or p_trial_days not between 0 and 365 then
    raise exception 'invalid fee settings' using errcode = '22023';
  end if;
  update public.platform_settings
  set commission_rate_bps = p_commission_rate_bps, monthly_fee_cents = p_monthly_fee_cents,
      setup_fee_cents = p_setup_fee_cents, trial_days = p_trial_days,
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$$;

revoke all on function private.store_billing_start(timestamptz, integer) from public;
revoke all on function public.generate_monthly_fees() from public, anon, authenticated;
revoke all on function public.set_platform_fees(integer, bigint, bigint, integer) from public, anon;
grant execute on function public.generate_monthly_fees() to service_role;
grant execute on function public.set_platform_fees(integer, bigint, bigint, integer) to authenticated;
