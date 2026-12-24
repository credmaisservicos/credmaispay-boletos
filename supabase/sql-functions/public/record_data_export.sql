CREATE OR REPLACE FUNCTION public.record_data_export(p_scope text, p_filters text[], p_row_count integer, p_full_document boolean DEFAULT false, p_operator_store uuid DEFAULT NULL::uuid, p_period jsonb DEFAULT '{}'::jsonb) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
