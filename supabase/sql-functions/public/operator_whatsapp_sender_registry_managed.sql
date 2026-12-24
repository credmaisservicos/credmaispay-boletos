CREATE OR REPLACE FUNCTION public.operator_whatsapp_sender_registry_managed() RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  return coalesce((select s.managed from public.whatsapp_sender_registry_state s where s.singleton), false);
end; $$;
