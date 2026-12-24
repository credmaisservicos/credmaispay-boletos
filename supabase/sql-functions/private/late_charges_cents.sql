CREATE OR REPLACE FUNCTION private.late_charges_cents(p_amount_cents bigint, p_due_on date, p_on date) RETURNS bigint
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case when p_on<=d.effective_day then 0::bigint else
    (round(p_amount_cents::numeric*s.late_fee_bps/10000)
      +round(p_amount_cents::numeric*s.late_interest_monthly_bps/10000*(p_on-d.effective_day)/30))::bigint
  end
  from public.platform_settings s
  cross join lateral (select private.collection_effective_due_on(p_due_on) effective_day offset 0) d
  where s.singleton;
$$;

CREATE OR REPLACE FUNCTION private.late_charges_cents(p_sale_id uuid, p_amount_cents bigint, p_due_on date, p_on date) RETURNS bigint
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case when p_on<=d.effective_day then 0::bigint else
    (round(p_amount_cents::numeric*coalesce(s.late_fee_bps,0)/10000)
      +round(p_amount_cents::numeric*coalesce(s.late_interest_monthly_bps,0)/10000*(p_on-d.effective_day)/30))::bigint
  end
  from public.sales s
  cross join lateral (select private.collection_effective_due_on(p_due_on) as effective_day offset 0) d
  where s.id=p_sale_id;
$$;
