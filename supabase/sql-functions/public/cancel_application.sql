CREATE OR REPLACE FUNCTION public.cancel_application(p_application_id uuid, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_operator()) and not ((select private.store_can('vendas_cancelar')) and (select private.store_can('propostas_ler'))) then
    raise exception 'store permission required' using errcode = '42501';
  end if;
  if not (select private.can_see_application(p_application_id)) then
    raise exception 'application not found' using errcode = 'P0002';
  end if;
  perform private.cancel_application(p_application_id, p_reason);
end; $$;
