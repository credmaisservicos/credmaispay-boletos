CREATE OR REPLACE FUNCTION private.record_previous_data_export(p_scope text, p_filters text[], p_row_count integer, p_full_document boolean DEFAULT false, p_operator_store uuid DEFAULT NULL::uuid, p_period jsonb DEFAULT '{}'::jsonb) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid; v_filters text[];
begin
  if p_scope='loja/recompra' then
    v_store:=private.store_repurchase_unit();
    if not coalesce(private.store_can('clientes_exportar'),false) or p_full_document is distinct from false then
      raise exception 'export access required' using errcode='42501';
    end if;
    if p_row_count is null or p_row_count not between 0 and 300 or coalesce(cardinality(p_filters),0)>100 then
      raise exception 'invalid export metadata' using errcode='22023';
    end if;
    select coalesce(array_agg(distinct f order by f),'{}') into v_filters from unnest(p_filters) f
    where f in('q','filtro','ordem','contato');
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_store,(select auth.uid()),'data.exported',jsonb_build_object('scope',p_scope,'filters',v_filters,
      'row_count',p_row_count,'period','{}'::jsonb,'full_document',false));
    return true;
  end if;
  return private.record_data_export_before_repurchase(p_scope,p_filters,p_row_count,p_full_document,p_operator_store,p_period);
end;
$$;
