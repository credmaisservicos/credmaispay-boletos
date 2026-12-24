CREATE OR REPLACE FUNCTION public.create_store_credit_topup(p_amount_cents bigint) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.store_can('consultas_recarregar')) then raise exception 'store access required' using errcode = '42501'; end if;
  return private.create_store_credit_topup(p_amount_cents);
end; $$;
