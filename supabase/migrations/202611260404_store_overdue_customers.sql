create function public.store_overdue_customers(p_query text default '',p_min_days integer default null,
  p_min_cents bigint default null,p_page integer default 1,p_export boolean default false)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  v_store uuid:=(select private.current_store_id());
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_search text:=lower(btrim(coalesce(p_query,'')));
  v_digits text:=case when v_search ~ '^[0-9./ -]+$' then regexp_replace(v_search,'\D','','g') else '' end;
  v_page_size constant integer:=20;
  v_export_limit constant integer:=10000;
  v_result jsonb;
begin
  if v_store is null or not (select private.store_can('financeiro_ler'))
    or (p_export is true and not (select private.store_can('financeiro_exportar'))) then
    raise exception 'overdue customer access required' using errcode='42501';
  end if;
  if length(v_search)>100 or p_min_days not between 1 and 99999 or p_min_cents not between 0 and 99999999999
    or p_page is null or p_page not between 1 and 100000 or p_export is null then
    raise exception 'invalid overdue filters' using errcode='22023';
  end if;

  with due_items as (
    select s.application_id,i.due_on,i.amount_cents
    from public.installments i join public.sales s on s.id=i.sale_id and s.store_id=i.store_id
    where i.store_id=v_store and s.status='active' and i.status not in ('paid','cancelled')
      and i.agreement_id is null and i.due_on<v_today
    union all
    select s.application_id,i.due_on,i.amount_cents
    from public.agreement_installments i join public.agreements a on a.id=i.agreement_id and a.store_id=i.store_id
    join public.sales s on s.id=a.sale_id and s.store_id=a.store_id
    where i.store_id=v_store and s.status='active' and a.status='active' and i.status not in ('paid','cancelled') and i.due_on<v_today
  ), totals as (
    select ap.customer_id,min(i.due_on) as oldest_due_on,count(*) as overdue_count,sum(i.amount_cents)::bigint as overdue_cents
    from due_items i join public.applications ap on ap.id=i.application_id and ap.store_id=v_store group by ap.customer_id
  ), filtered as materialized (
    select c.id,c.full_name,c.cpf,c.phone,c.neighborhood,t.oldest_due_on,v_today-t.oldest_due_on as overdue_days,t.overdue_count,t.overdue_cents
    from totals t join public.customers c on c.id=t.customer_id and c.store_id=v_store
    where (p_min_days is null or v_today-t.oldest_due_on>=p_min_days) and (p_min_cents is null or t.overdue_cents>=p_min_cents)
      and (v_search='' or strpos(lower(c.full_name),v_search)>0 or (length(v_digits)>=3 and strpos(c.cpf,v_digits)>0))
  ), bounds as (
    select count(*) as n,least(p_page,greatest(1,(count(*)+v_page_size-1)/v_page_size)) as page from filtered
  ), picked as (
    select * from filtered order by full_name,id
    limit (case when p_export then v_export_limit+1 else v_page_size end)
    offset (select case when p_export then 0 else (page-1)*v_page_size end from bounds)
  )
  select jsonb_build_object('count',b.n,'page',case when p_export then 1 else b.page end,'rows',coalesce((
    select jsonb_agg(case when p_export then to_jsonb(p)-array['cpf','phone','neighborhood'] else to_jsonb(p) end order by p.full_name,p.id) from picked p
  ),'[]'::jsonb)) into v_result from bounds b;
  if p_export and (v_result->>'count')::bigint>v_export_limit then raise exception 'overdue export row limit' using errcode='54000'; end if;
  return v_result;
end;
$$;

create or replace function public.record_data_export(p_scope text,p_filters text[],p_row_count integer,
  p_full_document boolean default false,p_operator_store uuid default null,p_period jsonb default '{}'::jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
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

revoke all on function public.store_overdue_customers(text,integer,bigint,integer,boolean) from public,anon,authenticated,service_role;
grant execute on function public.store_overdue_customers(text,integer,bigint,integer,boolean) to authenticated;
notify pgrst,'reload schema';
