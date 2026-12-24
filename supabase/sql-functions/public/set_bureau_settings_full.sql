CREATE OR REPLACE FUNCTION public.set_bureau_settings_full(p_markup_bps integer, p_store_enabled boolean, p_default_items text[], p_reuse_days integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  perform public.set_bureau_reuse_days(p_reuse_days);
  perform public.set_bureau_settings(p_markup_bps, p_store_enabled, p_default_items);
end; $$;
