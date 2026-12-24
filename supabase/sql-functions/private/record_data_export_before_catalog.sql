CREATE OR REPLACE FUNCTION private.record_data_export_before_catalog(p_scope text, p_filters text[], p_row_count integer, p_full_document boolean DEFAULT false, p_operator_store uuid DEFAULT NULL::uuid, p_period jsonb DEFAULT '{}'::jsonb) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_filters text[];
begin
  if p_scope = 'operador/vencidas' and p_full_document is true and not (select private.operator_can('admin')) then
    raise exception 'export access required' using errcode = '42501';
  end if;
  if p_scope is distinct from 'operador/indicacoes' then
    return private.record_data_export_before_operator_cpf(p_scope, p_filters, p_row_count, p_full_document, p_operator_store, p_period);
  end if;
  if not (select private.is_operator()) or (p_full_document is true and not (select private.operator_can('credit'))) then
    raise exception 'export access required' using errcode = '42501';
  end if;
  if p_full_document is true and not (select private.recent_mfa(300)) then
    raise exception 'recent second factor required' using errcode = '28000';
  end if;
  if p_row_count is null or not (p_row_count between 0 and 50) or coalesce(cardinality(p_filters), 0) > 100 then
    raise exception 'invalid export metadata' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct key order by key), '{}') into v_filters from unnest(p_filters) key where key in ('filtro', 'pagina', 'cpf_completo');
  insert into public.audit_events(actor_id, event_type, details)
  values((select auth.uid()), 'data.exported', jsonb_build_object('scope', p_scope, 'filters', v_filters, 'row_count', p_row_count,
    'period', '{}'::jsonb, 'full_document', p_full_document is true));
  return true;
end;
$$;
