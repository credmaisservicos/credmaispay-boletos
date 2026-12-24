CREATE OR REPLACE FUNCTION private.can_see_sale(p_sale_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce((select private.can_see_application(s.application_id) from public.sales s where s.id = p_sale_id), false)
$$;
