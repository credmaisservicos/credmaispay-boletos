-- Guard policy changes and restores at the RPC boundary.

create or replace function public.set_approval_validity(p_days integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_days not between 1 and 30 then raise exception 'invalid days' using errcode = '22023'; end if;
  update public.platform_settings set approval_valid_days = p_days, updated_by = (select auth.uid()), updated_at = now() where singleton;
end; $$;

create or replace function public.set_auto_approval(p_enabled boolean, p_max_cents bigint, p_min_paid integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.operator_can('settings')) then
    raise exception 'admin access required' using errcode = '42501';
  end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  update public.platform_settings
  set auto_approve_enabled = p_enabled, auto_approve_max_cents = p_max_cents, auto_approve_min_paid = p_min_paid,
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'settings.changed', jsonb_build_object('auto_approve_enabled', p_enabled,
    'auto_approve_max_cents', p_max_cents, 'auto_approve_min_paid', p_min_paid));
end;
$$;

create or replace function public.set_cpf_credit_limit(p_cpf text, p_limit_cents bigint, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if v_cpf !~ '^\d{11}$' then raise exception 'invalid cpf' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('cpf-credit:'||v_cpf,0));
  if p_limit_cents is null then
    delete from public.cpf_credit_limits where cpf = v_cpf;
  else
    if p_limit_cents < 0 or p_limit_cents > 100000000 then raise exception 'invalid limit' using errcode = '22023'; end if;
    insert into public.cpf_credit_limits (cpf, limit_cents, reason, set_by) values (v_cpf, p_limit_cents, nullif(trim(coalesce(p_reason, '')), ''), (select auth.uid()))
    on conflict (cpf) do update set limit_cents = excluded.limit_cents, reason = excluded.reason, set_by = excluded.set_by, set_at = now();
  end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (null, (select auth.uid()), 'credit_limit.changed', jsonb_build_object('cpf_end', right(v_cpf, 4), 'limit_cents', p_limit_cents));
end; $$;

create or replace function public.revert_platform_settings(p_event uuid, p_keys text[])
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_allowed constant text[] := array[
    'default_addon_rate_bps', 'default_weekly_rate_bps', 'default_fortnightly_rate_bps',
    'commission_rate_bps', 'monthly_fee_cents', 'setup_fee_cents', 'trial_days', 'setup_block_days',
    'beneficiary_legal_name', 'beneficiary_cnpj', 'beneficiary_address', 'support_phone', 'support_email',
    'late_fee_bps', 'late_interest_monthly_bps', 'reminder_days_before', 'max_installments', 'approval_valid_days',
    'auto_approve_max_cents', 'auto_approve_min_paid', 'agreement_max_discount_bps', 'notice_text', 'notice_until',
    'hours_start', 'hours_end', 'operation_goal_cents', 'payout_daily_batch', 'payout_batch_min_cents',
    'agreement_offers_enabled', 'agreement_offer_max_installments', 'agreement_offer_min_part_cents',
    'agreement_offer_max_overdue_days', 'agreement_offer_discount_bps', 'bureau_markup_bps', 'bureau_store_enabled',
    'bureau_reuse_days', 'referral_enabled', 'referral_benefit_text',
    'overdue_reminder_days', 'hours_days', 'max_installments_by_segment',
    'bureau_default_items', 'bureau_quick_items', 'bureau_full_items'];
  v_diff jsonb;
  v_now jsonb;
  v_key text;
  v_old jsonb;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_keys is null or cardinality(p_keys) = 0 or exists (select 1 from unnest(p_keys) as k where k <> all (v_allowed)) then
    raise exception 'invalid setting' using errcode = '22023';
  end if;
  select e.details into v_diff from public.security_events e where e.id = p_event and e.event_type = 'settings.changed';
  if v_diff is null then raise exception 'change not found' using errcode = 'P0002'; end if;
  select to_jsonb(s) into v_now from public.platform_settings s where s.singleton;
  foreach v_key in array p_keys loop
    if not (v_diff ? v_key) or (v_diff -> v_key -> 'para') is distinct from (v_now -> v_key) then
      raise exception 'setting changed again' using errcode = '55000';
    end if;
    v_old := v_diff -> v_key -> 'de';
    -- The column checks cover sizes and ranges; these repeat the rules their own forms enforce.
    if v_key in ('overdue_reminder_days', 'hours_days', 'bureau_default_items', 'bureau_quick_items', 'bureau_full_items')
      and jsonb_typeof(v_old) is distinct from 'array' then
      raise exception 'invalid previous value' using errcode = '22023';
    end if;
    if v_key = 'bureau_default_items' and exists (select 1 from jsonb_array_elements_text(v_old) x
      where not exists (select 1 from public.bureau_items i where i.code = x and 'cpf' = any (i.documents))) then
      raise exception 'invalid previous value' using errcode = '22023';
    end if;
    if v_key in ('bureau_quick_items', 'bureau_full_items') and exists (select 1 from jsonb_array_elements_text(v_old) x
      where not exists (select 1 from public.bureau_items i where i.code = x)) then
      raise exception 'invalid previous value' using errcode = '22023';
    end if;
    if v_key = 'max_installments_by_segment' and (jsonb_typeof(v_old) is distinct from 'object'
      or exists (select 1 from jsonb_each(v_old) e where jsonb_typeof(e.value) <> 'number' or (e.value)::numeric not between 1 and 48 or (e.value)::numeric <> trunc((e.value)::numeric))) then
      raise exception 'invalid previous value' using errcode = '22023';
    end if;
  end loop;
  foreach v_key in array p_keys loop
    execute format(
      'update public.platform_settings set %1$I = (jsonb_populate_record(null::public.platform_settings, jsonb_build_object(%2$L, $1))).%1$I, updated_by = (select auth.uid()), updated_at = now() where singleton',
      v_key, v_key) using (v_diff -> v_key -> 'de');
  end loop;
end;
$function$;
