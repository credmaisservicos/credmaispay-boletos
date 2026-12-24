CREATE OR REPLACE FUNCTION private.store_pix_change_status(p_change private.store_pix_changes) RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select case
    when p_change.contested_at is not null then 'contested'
    when p_change.activated_at is not null then 'activated'
    when private.store_pix_protected_terms(p_change.store_id) then 'protected_terms'
    when p_change.checked_at is null then 'ownership_pending'
    when p_change.approval_id is null and exists(select 1 from private.dual_approvals q where q.action='store_pix_change'
        and q.object_id=p_change.id and q.approved_at is null and q.invalidated_at is null) then 'awaiting_second'
    when p_change.approval_id is null then 'awaiting_review'
    when private.store_pix_change_hold_until(p_change.id) is null then 'notices_pending'
    when private.store_pix_change_hold_until(p_change.id)>now() then 'contest_period'
    else 'ready'
  end;
$$;
