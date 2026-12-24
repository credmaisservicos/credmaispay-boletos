CREATE OR REPLACE FUNCTION public.module_export(p_module text, p_filters jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare
  f jsonb := coalesce(p_filters,'{}'::jsonb);
  v_month date;
  v_page jsonb;
  v_count bigint;
begin
  if p_module is distinct from 'loja_pos-venda' then
    return private.module_export_before_aftersale_deadlines(p_module,p_filters);
  end if;
  if jsonb_typeof(f)<>'object' then raise exception 'invalid export filters' using errcode='22023'; end if;
  if not coalesce(private.store_can('propostas_exportar'),false) then raise exception 'export permission required' using errcode='42501'; end if;
  v_month := nullif(f->>'month','')::date;
  if v_month is not null and (not isfinite(v_month) or extract(day from v_month)<>1) then
    raise exception 'invalid export period' using errcode='22023';
  end if;
  v_page := public.store_aftersales_page(coalesce(f->>'aftersale',''),coalesce(f->>'deadline',''),
    1,coalesce(f->>'query',''),coalesce(f->>'stage',''),nullif(f->>'from','')::date,nullif(f->>'until','')::date,null,5001);
  v_count := (v_page->>'total')::bigint;
  if v_count>5000 then raise exception 'export exceeds 5000 rows' using errcode='54000'; end if;
  return jsonb_build_object('count',v_count,'rows',v_page->'items');
end;
$$;
