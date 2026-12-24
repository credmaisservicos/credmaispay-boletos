CREATE OR REPLACE FUNCTION public.request_sale_cancellation(p_sale_id uuid, p_kind text, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.can_see_sale(p_sale_id)) then raise exception 'access denied' using errcode = '42501'; end if;
  if not (select private.store_can('vendas_cancelar')) then raise exception 'store permission required' using errcode = '42501'; end if;
  perform private.request_sale_cancellation(p_sale_id, p_kind, p_reason);
end; $$;
