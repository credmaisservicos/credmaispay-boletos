CREATE OR REPLACE FUNCTION private.module_export_before_aftersale_deadlines(p_module text, p_filters jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare
 f jsonb:=coalesce(p_filters,'{}'::jsonb);v_store uuid;v_month date;v_from date;v_until date;
 v_query text;v_stage text;v_result jsonb;v_page jsonb;v_rows jsonb:='[]'::jsonb;v_count integer;v_key text;v_funnel jsonb;
begin
 if jsonb_typeof(f)<>'object' or p_module is null or p_module not in ('operador_custos','operador_prospeccao','operador_funil','loja_orcamentos','loja_interesses','loja_pos-venda','loja_agenda','loja_funil','rua_oportunidades','rua_metas') then raise exception 'invalid export module' using errcode='22023';end if;
 if auth.uid() is null then raise exception 'session required' using errcode='42501';end if;
 if p_module like 'operador_%' then
  if not coalesce(private.operator_can(case when p_module='operador_prospeccao' then 'admin' else 'finance' end),false) then raise exception 'operator permission required' using errcode='42501';end if;
 elsif p_module like 'loja_%' then
  v_store:=private.current_store_id();
  if v_store is null or not ((select private.store_can('propostas_exportar')) and (select private.store_can(case when p_module = 'loja_pos-venda' then 'pos_venda_ler' else 'agenda_ler' end))) or not exists(select 1 from public.stores where id=v_store and active) or public.store_billing_block(v_store) then raise exception 'store selling access required' using errcode='42501';end if;
 else
  if private.current_field_agent() is null then raise exception 'field access required' using errcode='42501';end if;
 end if;
 v_month:=coalesce(nullif(f->>'month','')::date,date_trunc('month',now() at time zone 'America/Sao_Paulo')::date);
 v_from:=nullif(f->>'from','')::date;v_until:=nullif(f->>'until','')::date;
 if not isfinite(v_month) or extract(day from v_month)<>1 or (v_from is not null and not isfinite(v_from)) or (v_until is not null and not isfinite(v_until)) or (v_from is not null and v_until is not null and v_until<v_from) then raise exception 'invalid export period' using errcode='22023';end if;
 v_query:=coalesce(f->>'query','');v_stage:=coalesce(f->>'stage','');
 if p_module='operador_custos' then
  with filtered as materialized (
   select e.id,e.competence,e.category,e.description,e.amount_cents::text amount_cents,e.status,e.created_at from public.operator_expenses e
   where e.competence=v_month and (v_query='' or e.description ilike '%'||left(v_query,80)||'%') and (v_stage='' or e.status=v_stage) and (coalesce(f->>'category','')='' or e.category=f->>'category')
  ) select jsonb_build_object('count',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(to_jsonb(q) order by created_at desc,id desc) from(select * from filtered order by created_at desc,id desc limit 5001)q),'[]'::jsonb)) into v_result;
 elsif p_module='operador_prospeccao' then
  with filtered as materialized (
   select p.id,p.name,p.contact,p.owner_id,p.stage,p.next_contact_on,p.created_at from public.operator_prospects p
   where (v_query='' or p.name ilike '%'||left(v_query,80)||'%') and (v_stage='' or p.stage=v_stage)
    and (v_stage<>'' or coalesce(f->>'closed','')='' or (f->>'closed'='closed' and p.stage in('closed','lost')) or (f->>'closed'='open' and p.stage not in('closed','lost')))
    and (nullif(f->>'owner','') is null or p.owner_id=(f->>'owner')::uuid) and (v_from is null or p.next_contact_on>=v_from) and (v_until is null or p.next_contact_on<=v_until)
  ) select jsonb_build_object('count',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(to_jsonb(q) order by next_contact_on nulls last,created_at desc,id desc) from(select * from filtered order by next_contact_on nulls last,created_at desc,id desc limit 5001)q),'[]'::jsonb)) into v_result;
 elsif p_module='loja_pos-venda' then
  v_page:=public.store_aftersales_page(1,v_query,v_stage,v_from,v_until,null,5001);
  v_result:=jsonb_build_object('count',(v_page->>'total')::bigint,'rows',v_page->'items');
 elsif p_module in('operador_funil','loja_funil') then
  if p_module='loja_funil' and nullif(f->>'store','') is not null and (f->>'store')::uuid<>v_store then raise exception 'foreign store filter' using errcode='42501';end if;
  v_funnel:=public.commercial_funnel(v_from,v_until,case when p_module='loja_funil' then v_store else nullif(f->>'store','')::uuid end,nullif(f->>'seller','')::uuid);
  foreach v_key in array array['interests','quotes','proposals','approved','sales'] loop
   v_rows:=v_rows||jsonb_build_array(jsonb_build_object('section','Atividade no período (entidades distintas)','metric',v_key,'value',v_funnel->>v_key,'base',null,'sales_cents',case when v_key='sales' then v_funnel->>'sales_cents' else null end,'from',v_from,'until',v_until));
   v_rows:=v_rows||jsonb_build_array(jsonb_build_object('section','Evolução dos interesses criados no período','metric',v_key,'value',v_funnel->'cohort'->>v_key,'base',v_funnel->'cohort'->>'interests','sales_cents',null,'from',v_from,'until',v_until));
  end loop;
  return jsonb_build_object('rows',v_rows,'count',jsonb_array_length(v_rows));
 elsif p_module='rua_metas' then
  v_page:=public.field_goal_results(v_month);
  select coalesce(jsonb_agg(x||jsonb_build_object('month',v_month,'sales_cents',x->>'sales_cents')),'[]'::jsonb) into v_rows from jsonb_array_elements(v_page->'items')x;
  v_result:=jsonb_build_object('rows',v_rows,'count',jsonb_array_length(v_rows));
 else
  case p_module
   when 'loja_orcamentos' then v_page:=public.store_quotations_export(v_query,v_stage,v_from,v_until);
   when 'loja_interesses' then v_page:=public.store_interests_export(v_query,v_stage,v_from,v_until);
   when 'loja_agenda' then v_page:=public.store_agenda_export(v_query,coalesce(f->>'kind',''),coalesce(f->>'period','open'));
   when 'rua_oportunidades' then v_page:=public.field_commercial_export(v_month,v_query,v_stage,coalesce(f->>'owner',''),coalesce(f->>'notice',''),v_until);
   else raise exception 'invalid module' using errcode='22023';
  end case;
  v_count:=coalesce((v_page->>'total')::integer,(v_page->>'count')::integer);
  if v_count is null then raise exception 'export source unavailable' using errcode='22023';end if;
  if v_count>5000 then raise exception 'export exceeds 5000 rows' using errcode='54000';end if;
  if p_module='loja_interesses' then
   select jsonb_set(v_page,'{items}',coalesce(jsonb_agg(case when x->>'contact_shared_at' is null then x||jsonb_build_object('contact_name',null,'contact_phone',null) else x end),'[]'::jsonb)) into v_page from jsonb_array_elements(v_page->'items')x;
  end if;
  v_rows:=coalesce(case when p_module='rua_oportunidades' then v_page->'opportunities' else v_page->'items' end,'[]'::jsonb);
  if jsonb_array_length(v_rows)<>v_count then raise exception 'incomplete export' using errcode='22023';end if;
  v_result:=jsonb_build_object('rows',v_rows,'count',v_count);
 end if;
 if (v_result->>'count')::bigint>5000 then raise exception 'export exceeds 5000 rows' using errcode='54000';end if;
 return v_result;
end$$;
