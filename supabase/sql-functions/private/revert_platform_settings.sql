CREATE OR REPLACE FUNCTION private.revert_platform_settings(p_event uuid, p_keys text[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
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
$_$;
