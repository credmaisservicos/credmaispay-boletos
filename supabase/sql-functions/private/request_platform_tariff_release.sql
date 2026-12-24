CREATE OR REPLACE FUNCTION private.request_platform_tariff_release(p_action text, p_after jsonb, p_effective_on date, p_event uuid DEFAULT NULL::uuid) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_object constant uuid:='00000000-0000-0000-0000-000000000000';
  v_before jsonb;
  v_snapshot jsonb;
  v_request uuid;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  perform private.require_settings_confirmation();
  v_before:=private.platform_tariff_values();
  p_after:=v_before||p_after;
  if v_before=p_after then return 'unchanged'; end if;
  if p_effective_on is null or not isfinite(p_effective_on) or p_effective_on<v_today+private.store_terms_change_notice_days() then
    raise exception 'tariff notice requires 30 days' using errcode='22023';
  end if;
  if exists(select 1 from private.platform_tariff_releases r where r.applied_at is null and r.blocked_at is null) then return 'scheduled_exists'; end if;
  if private.platform_tariffs_conflict_with_terms(v_before,p_after) then return 'protected_terms'; end if;
  if exists(select 1 from private.dual_approvals q where q.action=p_action and q.object_id=v_object
    and q.approved_at is null and q.invalidated_at is null) then return 'awaiting_second'; end if;
  v_snapshot:=jsonb_build_object('before',v_before,'after',p_after,'event_id',p_event,'effective_on',p_effective_on);
  insert into private.dual_approvals(action,object_id,amount_cents,snapshot_sha256,requested_by,review_details)
  values(p_action,v_object,0,encode(extensions.digest(v_snapshot::text,'sha256'),'hex'),(select auth.uid()),v_snapshot)
  returning id into v_request;
  insert into public.audit_events(actor_id,event_type,details)
  values((select auth.uid()),'finance.dual_approval_requested',v_snapshot||jsonb_build_object('request_id',v_request,'action',p_action));
  return 'awaiting_second';
end;
$$;
