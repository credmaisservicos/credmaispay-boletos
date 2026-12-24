CREATE OR REPLACE FUNCTION public.set_agreement_max_discount(p_bps integer) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.require_settings_confirmation();
  if p_bps is null or p_bps not between 0 and 10000 then raise exception 'invalid discount' using errcode='22023'; end if;
  return private.request_financial_settings('discount',null,jsonb_build_object('agreement_max_discount_bps',p_bps));
end;
$$;
