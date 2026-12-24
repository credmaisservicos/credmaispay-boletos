CREATE OR REPLACE FUNCTION public.set_bureau_settings(p_markup_bps integer, p_store_enabled boolean, p_default_items text[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_markup_bps is null or p_markup_bps not between 0 and 50000 or p_store_enabled is null or p_default_items is null
    or cardinality(p_default_items) > 15
    or exists (select 1 from unnest(p_default_items) x where not exists (select 1 from public.bureau_items i where i.code = x and 'cpf' = any (i.documents))) then
    raise exception 'invalid bureau settings' using errcode = '22023';
  end if;
  update public.platform_settings
  set bureau_markup_bps = p_markup_bps, bureau_store_enabled = p_store_enabled, bureau_default_items = p_default_items,
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end; $$;
