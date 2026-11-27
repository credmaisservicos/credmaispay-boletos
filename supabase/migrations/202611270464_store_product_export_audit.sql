alter function public.record_data_export(text, text[], integer, boolean, uuid, jsonb) rename to record_data_export_before_catalog;
alter function public.record_data_export_before_catalog(text, text[], integer, boolean, uuid, jsonb) set schema private;
revoke all on function private.record_data_export_before_catalog(text, text[], integer, boolean, uuid, jsonb) from public, anon, authenticated, service_role;

create function public.record_data_export(p_scope text, p_filters text[], p_row_count integer,
  p_full_document boolean default false, p_operator_store uuid default null, p_period jsonb default '{}'::jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid;
  v_store uuid;
begin
  if p_scope is distinct from 'loja/produtos' then
    return private.record_data_export_before_catalog(p_scope, p_filters, p_row_count, p_full_document, p_operator_store, p_period);
  end if;
  v_actor := (select auth.uid());
  v_store := (select private.current_store_id());
  if v_actor is null or v_store is null or p_full_document is true or not (select private.store_can('produtos_ler'))
    or coalesce(public.store_billing_block(v_store), true) then
    raise exception 'export access required' using errcode = '42501';
  end if;
  if p_row_count is null or p_row_count not between 0 and 20000 or coalesce(cardinality(p_filters), 0) > 100 then
    raise exception 'invalid export metadata' using errcode = '22023';
  end if;
  -- Catalog exports cover the selected unit. URL filters and caller-supplied store IDs are ignored.
  insert into public.audit_events(store_id, actor_id, event_type, details)
  values(v_store, v_actor, 'data.exported', jsonb_build_object('scope', p_scope, 'filters', '[]'::jsonb, 'row_count', p_row_count,
    'period', '{}'::jsonb, 'full_document', false));
  return true;
end;
$$;
revoke all on function public.record_data_export(text, text[], integer, boolean, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.record_data_export(text, text[], integer, boolean, uuid, jsonb) to authenticated;
notify pgrst, 'reload schema';
