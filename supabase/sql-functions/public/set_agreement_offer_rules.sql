CREATE OR REPLACE FUNCTION public.set_agreement_offer_rules(p_enabled boolean, p_max_installments integer, p_min_part_cents bigint, p_max_overdue_days integer, p_discount_bps integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_enabled is null or p_max_installments is null or p_max_installments not between 2 and 24 or p_min_part_cents is null
    or p_min_part_cents not between 100 and 10000000 or p_max_overdue_days is null or p_max_overdue_days not between 1 and 720
    or p_discount_bps is null or p_discount_bps not between 0 and 10000 then
    raise exception 'invalid value' using errcode = '22023';
  end if;
  update public.platform_settings
  set agreement_offers_enabled = p_enabled, agreement_offer_max_installments = p_max_installments, agreement_offer_min_part_cents = p_min_part_cents,
      agreement_offer_max_overdue_days = p_max_overdue_days, agreement_offer_discount_bps = p_discount_bps,
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$$;
