CREATE OR REPLACE FUNCTION private.request_revert_platform_settings_before_tariff_vigency(p_event uuid, p_keys text[]) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_protected constant text[]:=array['default_addon_rate_bps','default_weekly_rate_bps','default_fortnightly_rate_bps',
    'commission_rate_bps','monthly_fee_cents','setup_fee_cents','trial_days','setup_block_days','late_fee_bps',
    'late_interest_monthly_bps','agreement_max_discount_bps','auto_approve_max_cents','auto_approve_min_paid'];
  v_diff jsonb;
  v_before jsonb;
  v_after jsonb;
  v_expected jsonb;
begin
  perform private.require_settings_confirmation();
  if not coalesce(p_keys && v_protected,false) then
    perform private.revert_platform_settings(p_event,p_keys);
    return 'approved';
  end if;
  if cardinality(p_keys)>20 or array_position(p_keys,null) is not null then
    raise exception 'invalid setting selection' using errcode='22023';
  end if;
  select details into strict v_diff from public.security_events where id=p_event and event_type='settings.changed';
  if exists(select 1 from unnest(p_keys) k(key) where not ((v_diff->k.key) ?& array['de','para']) or v_diff->k.key is null) then
    raise exception 'invalid setting history' using errcode='22023';
  end if;
  select jsonb_object_agg(k.key,v_diff->k.key->'de'),jsonb_object_agg(k.key,v_diff->k.key->'para')
    into v_after,v_expected from unnest(p_keys) k(key);
  v_before:=private.settings_values_for_review(null,v_after);
  if v_before is distinct from v_expected then raise exception 'setting changed again' using errcode='55000'; end if;
  return private.request_financial_settings('revert',null,v_after,p_event);
end;
$$;
