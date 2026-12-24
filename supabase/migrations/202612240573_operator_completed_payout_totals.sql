-- Generated from supabase/sql-functions by scripts/sql-function-files.mjs. Grants and drops go below by hand.

-- function: public.operator_completed_payout_totals
CREATE OR REPLACE FUNCTION public.operator_completed_payout_totals(p_from timestamp with time zone, p_to timestamp with time zone) RETURNS TABLE(amount_cents bigint, commission_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if p_from is null or p_to is null or p_to<=p_from then raise exception 'invalid payout period' using errcode='22023'; end if;
  return query
  select coalesce(sum(p.amount_cents),0)::bigint,coalesce(sum(p.commission_cents),0)::bigint
  from public.store_payouts p
  where p.status='completed' and p.completed_at>=p_from and p.completed_at<p_to;
end;
$$;
-- end function: public.operator_completed_payout_totals

revoke all on function public.operator_completed_payout_totals(timestamp with time zone,timestamp with time zone) from public, anon;
grant execute on function public.operator_completed_payout_totals(timestamp with time zone,timestamp with time zone) to authenticated;
