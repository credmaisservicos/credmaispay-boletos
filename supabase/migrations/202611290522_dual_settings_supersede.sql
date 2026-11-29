-- A financial setting change waiting for the second administrator used to block every later request for the same
-- setting: a different value was answered "awaiting_second" without being recorded, and there was no way to drop the
-- stale request. Now a request with other values replaces the pending one (audited); an identical one stays pending.
create or replace function private.request_financial_settings(p_area text,p_store uuid,p_after jsonb,p_event uuid default null)
returns text language plpgsql set search_path='' as $$
declare
  v_object uuid:=coalesce(p_store,'00000000-0000-0000-0000-000000000000');
  v_actor uuid:=(select auth.uid());
  v_action text:='setting:'||p_area;
  v_before jsonb;
  v_snapshot jsonb;
  v_request uuid;
  v_pending private.dual_approvals;
begin
  perform private.require_settings_confirmation();
  v_before:=private.settings_values_for_review(p_store,p_after);
  if v_before=p_after then return 'unchanged'; end if;
  select * into v_pending from private.dual_approvals q where q.action=v_action and q.object_id=v_object
    and q.approved_at is null and q.invalidated_at is null order by q.requested_at desc limit 1 for update;
  if found then
    if v_pending.review_details->'after'=p_after then return 'awaiting_second'; end if;
    update private.dual_approvals set invalidated_at=now()
    where action=v_action and object_id=v_object and approved_at is null and invalidated_at is null;
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(p_store,v_actor,'finance.dual_approval_invalidated',
      jsonb_build_object('request_id',v_pending.id,'action',v_action,'reason','superseded'));
  end if;
  v_snapshot:=jsonb_build_object('before',v_before,'after',p_after,'event_id',p_event);
  insert into private.dual_approvals(action,object_id,store_id,amount_cents,snapshot_sha256,requested_by,review_details)
  values(v_action,v_object,p_store,0,encode(extensions.digest(v_snapshot::text,'sha256'),'hex'),v_actor,v_snapshot)
  returning id into v_request;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(p_store,v_actor,'finance.dual_approval_requested',
    jsonb_build_object('request_id',v_request,'action',v_action,'before',v_before,'after',p_after,'event_id',p_event));
  return 'awaiting_second';
end;
$$;
revoke all on function private.request_financial_settings(text,uuid,jsonb,uuid) from public,anon,authenticated,service_role;
