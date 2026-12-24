CREATE OR REPLACE FUNCTION public.review_store_advance_batch(p_payout_ids uuid[]) RETURNS TABLE(payout_id uuid, approval_id uuid, store_id uuid, store_name text, amount_cents bigint, payout_method text, masked_destination text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('finance')) then raise exception 'finance access required' using errcode='42501'; end if;
  if p_payout_ids is null or cardinality(p_payout_ids) not between 1 and 6 then
    raise exception 'select up to six advances' using errcode='22023';
  end if;
  return query
    select p.id,q.id,s.id,s.name,p.amount_cents,s.payout_method,
      '••••'||case when length(btrim(s.payout_destination))>4 then right(btrim(s.payout_destination),4) else '' end
    from public.store_payouts p
    join public.stores s on s.id=p.store_id
    join private.dual_approvals q on q.object_id=p.id and q.action='advance'
    join public.user_memberships m on m.user_id=q.requested_by and m.active and m.role='operator' and m.operator_role in ('admin','finance')
    where p.id=any(p_payout_ids) and p.source='advance' and p.status='awaiting_approval'
      and s.payout_method in ('pix','transfer') and nullif(btrim(s.payout_destination),'') is not null
      and q.approved_at is null and q.invalidated_at is null and q.requested_by<>(select auth.uid())
      and q.store_id=p.store_id and q.amount_cents=p.amount_cents
      and q.snapshot_sha256=encode(extensions.digest(private.store_advance_snapshot(p.sale_id,s)::text,'sha256'),'hex')
    order by p.created_at,p.id;
end;
$$;
