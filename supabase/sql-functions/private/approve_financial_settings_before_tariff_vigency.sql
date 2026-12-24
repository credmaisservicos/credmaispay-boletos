CREATE OR REPLACE FUNCTION private.approve_financial_settings_before_tariff_vigency(p_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_request private.dual_approvals;
  v_actor uuid:=(select auth.uid());
  v_after jsonb;
  v_snapshot jsonb;
  v_result text;
begin
  perform private.require_settings_confirmation();
  select * into v_request from private.dual_approvals q where q.id=p_id and q.action like 'setting:%'
    and q.approved_at is null and q.invalidated_at is null;
  if not found then return 'changed'; end if;
  if v_request.requested_by=v_actor then return 'own_request'; end if;
  v_after:=v_request.review_details->'after';
  v_snapshot:=v_request.review_details||jsonb_build_object('before',private.settings_values_for_review(v_request.store_id,v_after));
  if not exists(select 1 from public.user_memberships m where m.active and m.role='operator' and m.operator_role='admin'
    and m.user_id=v_request.requested_by) then
    update private.dual_approvals set invalidated_at=now() where id=v_request.id and approved_at is null;
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_request.store_id,v_actor,'finance.dual_approval_invalidated',jsonb_build_object('request_id',v_request.id,'action',v_request.action));
    return 'changed';
  end if;
  v_result:=private.review_dual_approval(v_request.action,v_request.object_id,v_request.store_id,0,v_snapshot,v_request.id);
  if v_result<>'approved' then return v_result; end if;
  case v_request.action
    when 'setting:rates' then perform private.set_default_payment_rates((v_after->>'default_addon_rate_bps')::integer,
      (v_after->>'default_weekly_rate_bps')::integer,(v_after->>'default_fortnightly_rate_bps')::integer);
    when 'setting:tariffs' then perform private.set_platform_fees((v_after->>'commission_rate_bps')::integer,
      (v_after->>'monthly_fee_cents')::bigint,(v_after->>'setup_fee_cents')::bigint,(v_after->>'trial_days')::integer,(v_after->>'setup_block_days')::integer);
    when 'setting:collection' then perform private.set_collection_policy((v_after->>'late_fee_bps')::integer,
      (v_after->>'late_interest_monthly_bps')::integer,(v_after->>'reminder_days_before')::integer,
      array(select jsonb_array_elements_text(v_after->'overdue_reminder_days')::integer));
    when 'setting:unit_tariffs' then perform private.set_store_fees_with_setup(v_request.store_id,(v_after->>'commission_rate_bps')::integer,
      (v_after->>'monthly_fee_cents')::bigint,(v_after->>'setup_fee_cents')::bigint);
    when 'setting:discount' then perform private.set_agreement_max_discount((v_after->>'agreement_max_discount_bps')::integer);
    when 'setting:automatic' then perform private.set_auto_approval((v_after->>'auto_approve_enabled')::boolean,
      (v_after->>'auto_approve_max_cents')::bigint,(v_after->>'auto_approve_min_paid')::integer);
    when 'setting:revert' then perform private.revert_platform_settings((v_request.review_details->>'event_id')::uuid,
      array(select jsonb_object_keys(v_after)));
  end case;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_request.store_id,v_actor,'finance.setting_change_applied',v_request.review_details||
    jsonb_build_object('request_id',v_request.id,'action',v_request.action,'requested_by',v_request.requested_by));
  return 'approved';
end;
$$;
