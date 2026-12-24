CREATE OR REPLACE FUNCTION private.record_data_export_before_repurchase(p_scope text, p_filters text[], p_row_count integer, p_full_document boolean DEFAULT false, p_operator_store uuid DEFAULT NULL::uuid, p_period jsonb DEFAULT '{}'::jsonb) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid; v_actor uuid; v_filters text[];
begin
  if p_scope='loja/cobrancas' then
    v_store:=(select private.current_store_id());
    v_actor:=(select auth.uid());
    if v_store is null or v_actor is null or not (select private.store_can('financeiro_ler')) or not (select private.store_can('financeiro_exportar'))
      or p_full_document is true then raise exception 'export access required' using errcode='42501'; end if;
    if p_row_count is null or p_row_count not between 0 and 10000 or coalesce(cardinality(p_filters),0)>100 then
      raise exception 'invalid overdue export metadata' using errcode='22023';
    end if;
    select coalesce(array_agg(distinct key order by key),'{}') into v_filters from unnest(p_filters) key
    where key in ('q','ref','dias','valor');
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_store,v_actor,'data.exported',jsonb_build_object('scope',p_scope,'filters',v_filters,'row_count',p_row_count,
      'period','{}'::jsonb,'full_document',false));
    return true;
  end if;
  if p_scope in ('operador/vendas','operador/repasses','operador/relatorios','operador/painel','operador/conciliacao')
    and not (select private.operator_can('finance')) then raise exception 'export access required' using errcode='42501'; end if;
  if p_scope in ('operador/auditoria','operador/lojas') and not (select private.operator_can('admin')) then
    raise exception 'export access required' using errcode='42501';
  end if;
  return private.record_data_export(p_scope,p_filters,p_row_count,p_full_document,p_operator_store,p_period);
end;
$$;
