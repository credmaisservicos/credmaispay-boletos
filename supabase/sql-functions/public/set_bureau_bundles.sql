CREATE OR REPLACE FUNCTION public.set_bureau_bundles(p_quick text[], p_full text[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_quick is null or p_full is null or cardinality(p_quick) > 15 or cardinality(p_full) > 15
    or exists (select 1 from unnest(p_quick || p_full) x where not exists (select 1 from public.bureau_items i where i.code = x)) then
    raise exception 'invalid bureau bundles' using errcode = '22023';
  end if;
  update public.platform_settings
  set bureau_quick_items = p_quick, bureau_full_items = p_full, updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$$;
