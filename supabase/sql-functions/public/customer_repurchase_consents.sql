CREATE OR REPLACE FUNCTION public.customer_repurchase_consents(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text:=private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return coalesce((select jsonb_agg(to_jsonb(u)-'customer_id'-'has_active_relationship' order by u.store_label,u.store_id)
    from private.customer_repurchase_units(v_cpf) u where u.has_active_relationship or u.allowed),'[]'::jsonb);
end $$;
