CREATE OR REPLACE FUNCTION public.claim_payout_notices(p_limit integer DEFAULT 50) RETURNS TABLE(notice_id uuid, store_id uuid, amount_cents bigint, payout_count integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  return query
  update public.store_payout_notices n set sent_at = now()
  where n.id in (
    select x.id from public.store_payout_notices x
    where x.sent_at is null and x.created_at > now() - interval '2 days'
    order by x.created_at limit least(greatest(coalesce(p_limit, 50), 1), 200)
    for update skip locked
  )
  returning n.id, n.store_id, n.amount_cents, n.payout_count;
end;
$$;
