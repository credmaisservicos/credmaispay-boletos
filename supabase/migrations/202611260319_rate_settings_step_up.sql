-- Require recent confirmation at every rate and credit terms entry point.

CREATE OR REPLACE FUNCTION public.set_default_addon_rate(p_rate_bps integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (select private.operator_can('admin')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_rate_bps is null or p_rate_bps not between 0 and 10000 then
    raise exception 'rate must be between 0 and 100 percent' using errcode = '22023';
  end if;
  update public.platform_settings
  set default_addon_rate_bps = p_rate_bps, updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.set_default_payment_rates(p_monthly_rate_bps integer, p_weekly_rate_bps integer, p_fortnightly_rate_bps integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (select private.operator_can('admin')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_monthly_rate_bps is null or p_monthly_rate_bps not between 0 and 10000
    or p_weekly_rate_bps is null or p_weekly_rate_bps not between 0 and 10000
    or p_fortnightly_rate_bps is null or p_fortnightly_rate_bps not between 0 and 10000 then
    raise exception 'rates must be between 0 and 100 percent' using errcode = '22023';
  end if;
  update public.platform_settings
  set default_addon_rate_bps = p_monthly_rate_bps,
      default_weekly_rate_bps = p_weekly_rate_bps,
      default_fortnightly_rate_bps = p_fortnightly_rate_bps,
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.set_platform_fees(p_commission_rate_bps integer, p_monthly_fee_cents bigint, p_setup_fee_cents bigint, p_trial_days integer, p_setup_block_days integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_commission_rate_bps is null or p_commission_rate_bps not between 0 and 10000
    or p_monthly_fee_cents is null or p_monthly_fee_cents not between 0 and 10000000
    or p_setup_fee_cents is null or p_setup_fee_cents not between 0 and 10000000
    or p_trial_days is null or p_trial_days not between 0 and 365
    or p_setup_block_days is null or p_setup_block_days not between 0 and 90 then
    raise exception 'invalid fee settings' using errcode = '22023';
  end if;
  update public.platform_settings
  set commission_rate_bps = p_commission_rate_bps, monthly_fee_cents = p_monthly_fee_cents,
      setup_fee_cents = p_setup_fee_cents, trial_days = p_trial_days, setup_block_days = p_setup_block_days,
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.set_collection_policy(p_late_fee_bps integer, p_late_interest_monthly_bps integer, p_reminder_days_before integer, p_overdue_reminder_days integer[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  update public.platform_settings
  set late_fee_bps = p_late_fee_bps,
      late_interest_monthly_bps = p_late_interest_monthly_bps,
      reminder_days_before = p_reminder_days_before,
      overdue_reminder_days = (select coalesce(array_agg(distinct d order by d), '{}') from unnest(coalesce(p_overdue_reminder_days, '{}')) d),
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$function$
;

create or replace function public.set_store_fees(p_store_id uuid, p_commission_rate_bps integer, p_monthly_fee_cents bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_store public.stores;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if (p_commission_rate_bps is not null and p_commission_rate_bps not between 0 and 10000) or (p_monthly_fee_cents is not null and p_monthly_fee_cents < 0) then
    raise exception 'invalid value' using errcode = '22023';
  end if;
  select * into v_store from public.stores where id = p_store_id for update;
  if not found then raise exception 'store not found' using errcode = 'P0002'; end if;
  if v_store.commission_rate_bps is not distinct from p_commission_rate_bps and v_store.monthly_fee_cents is not distinct from p_monthly_fee_cents then return; end if;
  update public.stores set commission_rate_bps = p_commission_rate_bps, monthly_fee_cents = p_monthly_fee_cents,
    monthly_fee_since = case when v_store.monthly_fee_cents is distinct from p_monthly_fee_cents then (now() at time zone 'America/Sao_Paulo')::date else monthly_fee_since end
  where id = p_store_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), 'store.fees_changed', jsonb_build_object(
    'commission_from', v_store.commission_rate_bps, 'commission_to', p_commission_rate_bps,
    'monthly_fee_from', v_store.monthly_fee_cents, 'monthly_fee_to', p_monthly_fee_cents));
end $$;

create or replace function public.set_agreement_max_discount(p_bps integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_bps is null or p_bps not between 0 and 10000 then raise exception 'invalid value' using errcode = '22023'; end if;
  update public.platform_settings set agreement_max_discount_bps = p_bps, updated_by = (select auth.uid()), updated_at = now() where singleton;
end $$;

create or replace function public.set_store_fees_with_setup(
  p_store_id uuid, p_commission_rate_bps integer, p_monthly_fee_cents bigint, p_setup_fee_cents bigint
) returns void language plpgsql security definer set search_path = '' as $$
declare v_store public.stores;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if (p_commission_rate_bps is not null and p_commission_rate_bps not between 0 and 10000)
    or (p_monthly_fee_cents is not null and p_monthly_fee_cents < 0)
    or (p_setup_fee_cents is not null and p_setup_fee_cents not between 0 and 10000000) then
    raise exception 'invalid value' using errcode = '22023';
  end if;
  select * into v_store from public.stores where id = p_store_id for update;
  if not found then raise exception 'store not found' using errcode = 'P0002'; end if;
  if v_store.commission_rate_bps is not distinct from p_commission_rate_bps
    and v_store.monthly_fee_cents is not distinct from p_monthly_fee_cents
    and v_store.setup_fee_cents is not distinct from p_setup_fee_cents then return; end if;
  update public.stores set commission_rate_bps = p_commission_rate_bps, monthly_fee_cents = p_monthly_fee_cents,
    setup_fee_cents = p_setup_fee_cents,
    monthly_fee_since = case when v_store.monthly_fee_cents is distinct from p_monthly_fee_cents
      then (now() at time zone 'America/Sao_Paulo')::date else monthly_fee_since end
  where id = p_store_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), 'store.fees_changed', jsonb_build_object(
    'commission_from', v_store.commission_rate_bps, 'commission_to', p_commission_rate_bps,
    'monthly_fee_from', v_store.monthly_fee_cents, 'monthly_fee_to', p_monthly_fee_cents,
    'setup_fee_from', v_store.setup_fee_cents, 'setup_fee_to', p_setup_fee_cents));
end; $$;

create or replace function public.set_installment_limits(p_default integer, p_by_segment jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('settings')) then raise exception 'admin required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_default is null or p_default not between 1 and 48 or p_by_segment is null or jsonb_typeof(p_by_segment) <> 'object'
    or exists (select 1 from jsonb_each(p_by_segment) e where jsonb_typeof(e.value) <> 'number' or (e.value)::integer not between 1 and 48) then
    raise exception 'invalid limits' using errcode = '22023';
  end if;
  update public.platform_settings set max_installments = p_default, max_installments_by_segment = p_by_segment where singleton;
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'settings.changed', jsonb_build_object('area', 'installment_limits', 'default', p_default, 'by_segment', p_by_segment));
end; $$;
