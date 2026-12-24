CREATE OR REPLACE FUNCTION public.operator_store_network_admin(p_store_id uuid) RETURNS uuid
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator admin required' using errcode = '42501'; end if;
  return (select n.user_id from private.store_network_admins n where n.store_id = p_store_id);
end;
$$;
