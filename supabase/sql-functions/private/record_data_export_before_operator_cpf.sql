CREATE OR REPLACE FUNCTION private.record_data_export_before_operator_cpf(p_scope text, p_filters text[], p_row_count integer, p_full_document boolean DEFAULT false, p_operator_store uuid DEFAULT NULL::uuid, p_period jsonb DEFAULT '{}'::jsonb) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_store uuid := (select private.current_store_id()); v_filters text[]; v_period jsonb;
begin
  if coalesce(p_scope,'') not in ('loja/desempenho','loja/relatorios') then
    return private.record_previous_data_export(p_scope,p_filters,p_row_count,p_full_document,p_operator_store,p_period);
  end if;
  if v_store is null or p_full_document is true
    or (p_scope='loja/desempenho' and not (select private.is_store_admin()))
    or (p_scope='loja/relatorios' and (not (select private.store_can('financeiro_ler'))
      or not (select private.store_can('financeiro_exportar')) or coalesce(public.store_billing_block(v_store),true))) then
    raise exception 'export access required' using errcode='42501';
  end if;
  if p_row_count is null or p_row_count<0 or (p_scope='loja/desempenho' and p_row_count>5000) or coalesce(cardinality(p_filters),0)>100 then
    raise exception 'invalid export metadata' using errcode='22023';
  end if;
  select coalesce(array_agg(distinct key order by key),'{}') into v_filters from unnest(p_filters) key
    where (p_scope='loja/desempenho' and key in ('periodo','q','ordem')) or (p_scope='loja/relatorios' and key in ('de','ate'));
  select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into v_period
  from jsonb_each_text(case when jsonb_typeof(p_period)='object' then p_period else '{}'::jsonb end)
  where key in ('de','ate') and value ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$';
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,(select auth.uid()),'data.exported',jsonb_build_object('scope',p_scope,'filters',v_filters,'row_count',p_row_count,
    'period',v_period,'full_document',false));
  return true;
end;
$_$;
