CREATE OR REPLACE FUNCTION public.approve_financial_settings(p_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_request private.dual_approvals;
  v_release private.platform_tariff_releases;
  v_actor uuid:=(select auth.uid());
  v_current jsonb;
  v_snapshot jsonb;
  v_effective_on date;
  v_result text;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  perform private.require_settings_confirmation();
  select * into v_request from private.dual_approvals q where q.id=p_id and q.approved_at is null and q.invalidated_at is null;
  if v_request.action is distinct from 'setting:tariffs' and not coalesce(
    v_request.action='setting:revert' and (v_request.review_details->'after' ?| private.platform_tariff_keys()),false) then
    return private.approve_financial_settings_before_tariff_vigency(p_id);
  end if;
  if v_request.requested_by=v_actor then return 'own_request'; end if;
  v_current:=private.platform_tariff_values();
  v_effective_on:=(v_request.review_details->>'effective_on')::date;
  v_snapshot:=v_request.review_details||jsonb_build_object('before',v_current);
  if v_effective_on is null or not isfinite(v_effective_on) or v_effective_on<v_today+private.store_terms_change_notice_days()
    or not exists(select 1 from public.user_memberships m where m.active and m.role='operator' and m.operator_role='admin'
      and m.user_id=v_request.requested_by) then
    update private.dual_approvals set invalidated_at=now() where id=p_id and approved_at is null and invalidated_at is null;
    if found then
      insert into public.audit_events(actor_id,event_type,details)
      values(v_actor,'finance.dual_approval_invalidated',jsonb_build_object('request_id',p_id,'action',v_request.action));
    end if;
    return 'changed';
  end if;
  if exists(select 1 from private.platform_tariff_releases r where r.applied_at is null and r.blocked_at is null) then return 'scheduled_exists'; end if;
  if private.platform_tariffs_conflict_with_terms(v_current,v_snapshot->'after') then return 'protected_terms'; end if;
  v_result:=private.review_dual_approval(v_request.action,v_request.object_id,null,0,v_snapshot,p_id);
  if v_result<>'approved' then return v_result; end if;
  insert into private.platform_tariff_releases(approval_id,effective_on,previous_values,next_values)
  values(p_id,v_effective_on,v_current,v_snapshot->'after') returning * into v_release;
  perform private.notify_platform_tariff_release(v_release);
  insert into public.audit_events(actor_id,event_type,details)
  values(v_actor,'finance.tariff_change_scheduled',v_snapshot||jsonb_build_object('request_id',p_id,'requested_by',v_request.requested_by));
  return 'scheduled';
end;
$$;
