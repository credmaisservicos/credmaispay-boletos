-- Downloading a prefilled template is a data export; applying it keeps its separate finance permissions.
alter function public.record_data_export(text, text[], integer, boolean, uuid, jsonb)
  rename to record_data_export_before_batch_billing;
alter function public.record_data_export_before_batch_billing(text, text[], integer, boolean, uuid, jsonb)
  set schema private;
revoke all on function private.record_data_export_before_batch_billing(text, text[], integer, boolean, uuid, jsonb)
  from public, anon, authenticated, service_role;

create function public.record_data_export(p_scope text, p_filters text[], p_row_count integer,
  p_full_document boolean default false, p_operator_store uuid default null, p_period jsonb default '{}'::jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_scope is distinct from 'operador/cobrancas/lote/modelo' then
    return private.record_data_export_before_batch_billing(p_scope, p_filters, p_row_count, p_full_document, p_operator_store, p_period);
  end if;
  if (select private.is_operator()) is not true or p_full_document is true then
    raise exception 'export access required' using errcode = '42501';
  end if;
  if p_row_count is null or p_row_count not between 0 and 20000 or coalesce(cardinality(p_filters), 0) > 100 then
    raise exception 'invalid export metadata' using errcode = '22023';
  end if;
  insert into public.audit_events(actor_id,event_type,details)
  values ((select auth.uid()),'data.exported',jsonb_build_object('scope',p_scope,'row_count',p_row_count,
    'filters',to_jsonb(case when 'tipo'=any(p_filters) then array['tipo'] else array[]::text[] end),
    'full_document',false,'period','{}'::jsonb));
  return true;
end;
$$;
revoke all on function public.record_data_export(text, text[], integer, boolean, uuid, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.record_data_export(text, text[], integer, boolean, uuid, jsonb) to authenticated;
notify pgrst,'reload schema';
