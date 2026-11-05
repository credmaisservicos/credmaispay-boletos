-- Save the bureau settings and reuse window in one database transaction.
create function public.set_bureau_settings_full(
  p_markup_bps integer,
  p_store_enabled boolean,
  p_default_items text[],
  p_reuse_days integer
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_reuse_days is null or p_reuse_days not between 0 and 365 then raise exception 'invalid days' using errcode = '22023'; end if;
  perform public.set_bureau_settings(p_markup_bps, p_store_enabled, p_default_items);
  perform public.set_bureau_reuse_days(p_reuse_days);
end; $$;
revoke all on function public.set_bureau_settings_full(integer, boolean, text[], integer) from public, anon;
grant execute on function public.set_bureau_settings_full(integer, boolean, text[], integer) to authenticated;
