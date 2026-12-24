CREATE OR REPLACE FUNCTION public.release_sale_cancellation(p_sale_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (coalesce((select auth.role()), '') <> 'service_role' and not private.operator_can('finance')) then
    raise exception 'operator finance access required' using errcode = '42501';
  end if;
  update public.sales set cancellation_pending_at = null
  where id = p_sale_id and status = 'active';
end;
$$;
