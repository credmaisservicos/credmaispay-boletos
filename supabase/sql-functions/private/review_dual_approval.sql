CREATE OR REPLACE FUNCTION private.review_dual_approval(p_action text, p_object uuid, p_store uuid, p_amount bigint, p_snapshot jsonb, p_request_id uuid DEFAULT NULL::uuid) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_limit bigint;
  v_pending private.dual_approvals;
  v_actor uuid:=(select auth.uid());
  v_sha text:=encode(extensions.digest(p_snapshot::text,'sha256'),'hex');
  v_explicit_review boolean:=p_action in ('installment_loss','store_fee_manual','asaas_installment_refund');
begin
  select * into v_pending from private.dual_approvals where action=p_action and object_id=p_object
    and approved_at is null and invalidated_at is null for update;
  if p_request_id is not null and v_pending.id is distinct from p_request_id then return 'changed'; end if;
  if v_pending.id is null then
    if p_action<>'asaas_installment_refund' then
      select dual_approval_limit_cents into strict v_limit from public.platform_settings where singleton for share;
      if (v_limit is null or p_amount<=v_limit) and not exists(
        select 1 from private.dual_approvals where action=p_action and object_id=p_object
      ) then return 'approved'; end if;
    end if;
    insert into private.dual_approvals(action,object_id,store_id,amount_cents,snapshot_sha256,requested_by,review_details)
    values(p_action,p_object,p_store,p_amount,v_sha,v_actor,case when v_explicit_review then p_snapshot else '{}'::jsonb end)
    returning * into v_pending;
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(p_store,v_actor,'finance.dual_approval_requested',
      jsonb_build_object('request_id',v_pending.id,'action',p_action,'object_id',p_object,'amount_cents',p_amount));
    return 'awaiting_second';
  end if;
  if v_explicit_review and p_request_id is null then return 'awaiting_second'; end if;
  if v_pending.requested_by=v_actor and p_action<>'advance' then return 'own_request'; end if;
  if v_pending.snapshot_sha256 is distinct from v_sha or v_pending.amount_cents is distinct from p_amount
    or v_pending.store_id is distinct from p_store
    or not exists(select 1 from public.user_memberships where user_id=v_pending.requested_by
      and active and role='operator' and operator_role in ('admin','finance')) then
    update private.dual_approvals set invalidated_at=now() where id=v_pending.id;
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(p_store,v_actor,'finance.dual_approval_invalidated',
      jsonb_build_object('request_id',v_pending.id,'action',p_action,'object_id',p_object));
    return 'changed';
  end if;
  if v_pending.requested_by=v_actor then return 'own_request'; end if;
  update private.dual_approvals set approved_by=v_actor,approved_at=now() where id=v_pending.id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(p_store,v_actor,'finance.dual_approval_confirmed',
    jsonb_build_object('request_id',v_pending.id,'requested_by',v_pending.requested_by,'action',p_action,
      'object_id',p_object,'amount_cents',p_amount));
  return 'approved';
end;
$$;
