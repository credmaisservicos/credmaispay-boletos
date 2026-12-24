CREATE OR REPLACE FUNCTION private.platform_tariffs_conflict_with_terms(p_before jsonb, p_after jsonb) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  lock table public.store_terms_pilot,public.store_terms_acceptances in share mode;
  return exists(select 1 from public.stores s
    where s.active and (
      (s.commission_rate_bps is null and p_before->'commission_rate_bps' is distinct from p_after->'commission_rate_bps')
      or (s.monthly_fee_cents is null and p_before->'monthly_fee_cents' is distinct from p_after->'monthly_fee_cents')
      or (s.setup_fee_cents is null and p_before->'setup_fee_cents' is distinct from p_after->'setup_fee_cents')
      or p_before->'setup_block_days' is distinct from p_after->'setup_block_days'
    ) and (
      exists(select 1 from public.store_terms_pilot p where p.store_id=s.id and p.enabled)
      or exists(select 1 from public.store_terms_acceptances a where a.store_id=s.id)
    ));
end;
$$;
