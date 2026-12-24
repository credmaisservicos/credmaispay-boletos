CREATE OR REPLACE FUNCTION private.guard_dual_approved_destination() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if row(new.payout_method,new.payout_destination,new.payout_pix_key_type) is distinct from
    row(old.payout_method,old.payout_destination,old.payout_pix_key_type)
    and exists(select 1 from private.dual_approvals q join public.store_payouts p on p.id=q.object_id
      where q.action='advance' and q.store_id=old.id and q.approved_at is not null and p.status in ('pending','processing')) then
    raise exception 'an approved advance is awaiting or undergoing transfer' using errcode='P0D01';
  end if;
  return new;
end;
$$;
