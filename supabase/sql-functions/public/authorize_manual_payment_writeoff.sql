CREATE OR REPLACE FUNCTION public.authorize_manual_payment_writeoff(p_reservation_id uuid, p_paid_on date, p_received_cents bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if public.authorize_manual_payment_writeoff(p_reservation_id,p_paid_on,p_received_cents,null,null)<>'authorized' then
    raise exception 'independent approval required' using errcode='28000';
  end if;
end;
$$;

CREATE OR REPLACE FUNCTION public.authorize_manual_payment_writeoff(p_reservation_id uuid, p_paid_on date, p_received_cents bigint, p_note text, p_request_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_claim public.sale_payment_creations;
  v_approval private.dual_approvals;
  v_sale_id uuid;
  v_store_id uuid;
  v_object uuid;
  v_snapshot jsonb;
  v_amount bigint;
  v_result text;
  v_actor uuid:=(select auth.uid());
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  select sale_id into v_sale_id from public.sale_payment_creations where reservation_id=p_reservation_id;
  select store_id into v_store_id from public.sales where id=v_sale_id for update;
  select * into v_claim from public.sale_payment_creations where reservation_id=p_reservation_id and sale_id=v_sale_id
    and kind='manual_writeoff' and expires_at>now() and writeoff_authorized_by is null and not writeoff_ready for update;
  if not found then raise exception 'write-off reservation unavailable' using errcode='22023'; end if;
  v_snapshot:=private.manual_payment_snapshot(v_claim,p_paid_on,p_received_cents,p_note);
  v_object:=(v_snapshot->>'object_id')::uuid;
  v_amount:=(v_snapshot->>'amount_cents')::bigint;

  if p_request_id is null and exists(select 1 from private.dual_approvals q
    where q.action='manual_payment' and q.object_id=v_object and q.approved_at is null and q.invalidated_at is null) then
    return 'awaiting_second';
  end if;
  select * into v_approval from private.dual_approvals where id=p_request_id and action='manual_payment'
    and object_id=v_object and invalidated_at is null and applied_at is null for update;
  if v_approval.approved_at is not null then
    if v_approval.approved_by is distinct from v_actor or v_approval.review_details is distinct from v_snapshot
      or not exists(select 1 from public.user_memberships m where m.user_id=v_approval.requested_by and m.active
        and m.role='operator' and m.operator_role in ('admin','finance')) then return 'changed'; end if;
  else
    v_result:=private.review_dual_approval('manual_payment',v_object,v_store_id,v_amount,v_snapshot,p_request_id);
    if v_result='awaiting_second' then
      update private.dual_approvals set review_details=v_snapshot
      where action='manual_payment' and object_id=v_object and requested_by=v_actor
        and approved_at is null and invalidated_at is null;
    end if;
    if v_result<>'approved' then return v_result; end if;
  end if;
  update public.sale_payment_creations set writeoff_authorized_by=v_actor,writeoff_paid_on=p_paid_on,
    writeoff_received_cents=p_received_cents,writeoff_approval_id=p_request_id where reservation_id=p_reservation_id;
  return 'authorized';
end;
$$;
