CREATE OR REPLACE FUNCTION public.set_payout_batching(p_enabled boolean, p_min_cents bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_enabled is null or p_min_cents is null or p_min_cents not between 0 and 10000000 then raise exception 'invalid value' using errcode = '22023'; end if;
  update public.platform_settings set payout_daily_batch = p_enabled, payout_batch_min_cents = p_min_cents, updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$$;
