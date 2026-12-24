CREATE OR REPLACE FUNCTION public.complete_sale(p_application_id uuid, p_first_due_on date) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.store_can('vendas_concluir')) then
    raise exception 'store permission required' using errcode = '42501';
  end if;
  if not (select private.can_see_application(p_application_id)) then
    raise exception 'application not found' using errcode = 'P0002';
  end if;
  return private.complete_sale(p_application_id, p_first_due_on);
end; $$;
