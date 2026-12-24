CREATE OR REPLACE FUNCTION public.pay_link_bundle(p_token text, p_numbers integer[]) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_sale_id uuid := private.payment_link_sale(p_token);
begin
  if v_sale_id is null then raise exception 'link required' using errcode = '42501'; end if;
  return private.bundle_quote(v_sale_id, p_numbers);
end;
$$;
