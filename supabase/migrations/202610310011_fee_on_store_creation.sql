-- The first monthly fee is charged when the store is registered (user decision, 2026-10-31:
-- "ao cadastrar essa loja gera a cobrança por pix de 99,90"). The fee for the registration month is
-- created immediately, due the same day; following months are created by the cron on the due day.

create function private.create_store_registration_fee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_fee bigint;
begin
  select s.monthly_fee_cents into v_fee from public.platform_settings s where s.singleton;
  if coalesce(v_fee, 0) > 0 then
    insert into public.store_fees (store_id, reference_month, amount_cents, due_on)
    values (new.id, date_trunc('month', v_today)::date, v_fee, v_today)
    on conflict (store_id, reference_month) do nothing;
  end if;
  return new;
end;
$$;

create trigger stores_registration_fee
  after insert on public.stores
  for each row execute function private.create_store_registration_fee();

-- Every active store now gets the monthly fee; the registration month is already covered by the
-- trigger, so the unique (store_id, reference_month) keeps this idempotent.
create or replace function public.generate_monthly_fees()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_month date := date_trunc('month', v_today)::date;
  v_settings public.platform_settings;
  v_count integer;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_settings from public.platform_settings where singleton;
  if v_settings.monthly_fee_cents is null or v_settings.monthly_fee_cents <= 0 then return 0; end if;
  insert into public.store_fees (store_id, reference_month, amount_cents, due_on)
  select st.id, v_month, v_settings.monthly_fee_cents, v_month + (v_settings.monthly_fee_due_day - 1)
  from public.stores st
  where st.active
  on conflict (store_id, reference_month) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function private.create_store_registration_fee() from public;
revoke all on function public.generate_monthly_fees() from public, anon, authenticated;
grant execute on function public.generate_monthly_fees() to service_role;
