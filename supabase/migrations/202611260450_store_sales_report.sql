create function public.store_sales_report(p_from date,p_to date,p_export boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_store uuid:=private.store_module_access('financeiro_ler');
  v_detail boolean:=(select private.store_can('propostas_ler')) and (select private.store_sees_all());
  v_seller boolean:=(select private.is_store_admin());
  v_days integer;
  v_from timestamptz;
  v_to timestamptz;
  v_previous timestamptz;
begin
  if coalesce(public.store_billing_block(v_store),true) or (p_export and not (select private.store_can('financeiro_exportar'))) then
    raise exception 'sales report access required' using errcode='42501';
  end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_from<date '0001-01-01'
    or p_from>p_to or p_to>(now() at time zone 'America/Sao_Paulo')::date or p_export is null then
    raise exception 'invalid sales report period' using errcode='22023';
  end if;
  v_days:=p_to-p_from+1;
  if p_from-v_days<date '0001-01-01' then raise exception 'invalid previous sales report period' using errcode='22023'; end if;
  v_from:=p_from::timestamp at time zone 'America/Sao_Paulo';
  v_to:=(p_to+1)::timestamp at time zone 'America/Sao_Paulo';
  v_previous:=(p_from-v_days)::timestamp at time zone 'America/Sao_Paulo';
  return (
    with credit as materialized (
      select s.sale_amount_cents cents,s.installment_count,s.created_at,a.created_by,
        case when v_detail then coalesce(nullif(lower(btrim(a.sale_description)),''),'Sem descrição') end description
      from public.sales s left join public.applications a on a.id=s.application_id and a.store_id=s.store_id
      where s.store_id=v_store and s.status<>'cancelled' and s.created_at>=v_previous and s.created_at<v_to
    ), retail as materialized (
      select id,total_cents cents,sold_by from public.store_retail_sales where store_id=v_store and paid_at>=v_from and paid_at<v_to
    ), proposals as materialized (
      select id,status,submitted_at from public.applications where store_id=v_store and submitted_at>=v_previous and submitted_at<v_to
    ), periods as (
      select w.offset_no,(select count(*) from credit c where c.created_at>=w.starts and c.created_at<w.ends) sales,
        (select coalesce(sum(c.cents),0) from credit c where c.created_at>=w.starts and c.created_at<w.ends) sales_cents,
        count(a.id) submitted,count(a.id) filter (where a.status in ('approved','sale_completed','expired')) approved,
        count(a.id) filter (where a.status='rejected') rejected,
        round(avg(extract(epoch from (d.first_at-a.submitted_at))/60) filter (where d.first_at>=a.submitted_at)) avg_minutes
      from (values (0,v_from,v_to),(1,v_previous,v_from)) as w(offset_no,starts,ends)
      left join proposals a on a.submitted_at>=w.starts and a.submitted_at<w.ends
      left join lateral (select min(d.created_at) first_at from public.application_decisions d where d.application_id=a.id) d on true
      group by w.offset_no,w.starts,w.ends
    ), team as materialized (
      select user_id,name from private.store_reporting_team(v_store) where v_seller
    ), sellers as (
      select 'credit'::text channel,c.created_by actor,count(*) quantity,sum(c.cents) amount_cents from credit c
      where v_seller and c.created_at>=v_from group by c.created_by
      union all
      select 'retail',r.sold_by,count(*),sum(r.cents) from retail r where v_seller group by r.sold_by
    ), groups as (
      select 'seller'::text dimension,s.channel,coalesce(t.name,'Sem vendedor identificado') label,s.quantity,s.amount_cents
      from sellers s left join team t on t.user_id=s.actor
      union all
      select 'product','credit',description,count(*),sum(cents) from credit where v_detail and created_at>=v_from group by description
      union all
      select 'product','retail',i.product_name,sum(i.quantity),sum(i.total_cents) from retail r join public.store_retail_sale_items i
        on i.sale_id=r.id and i.store_id=v_store where v_detail group by i.product_name
      union all
      select 'segment','credit',coalesce(st.segment,'Sem segmento'),p.sales,p.sales_cents
      from periods p cross join public.stores st where p.offset_no=0 and st.id=v_store
      union all
      select 'segment','retail',coalesce(st.segment,'Sem segmento'),(select count(*) from retail),(select coalesce(sum(cents),0) from retail)
      from public.stores st where st.id=v_store
    ) select jsonb_build_object('periods',(select jsonb_agg((to_jsonb(p)-'offset_no')||jsonb_build_object('offset',p.offset_no) order by p.offset_no) from periods p),
      'groups',coalesce((select jsonb_agg(to_jsonb(g) order by g.dimension,g.channel,lower(g.label),g.amount_cents,g.quantity) from groups g),'[]'::jsonb),
      'insights',case when v_detail then jsonb_build_object(
        'forms',(select count(*) from public.pre_applications p where p.store_id=v_store and p.created_at>=v_from and p.created_at<v_to),
        'forms_converted',(select count(*) from public.pre_applications p where p.store_id=v_store and p.created_at>=v_from and p.created_at<v_to
          and exists(select 1 from public.applications a join public.customers c on c.id=a.customer_id and c.store_id=v_store
            where a.store_id=v_store and c.cpf=p.cpf and a.submitted_at>=p.created_at and a.submitted_at<v_to)),
        'submitted',(select p.submitted from periods p where p.offset_no=0),
        'sales',(select p.sales from periods p where p.offset_no=0),
        'avg_ticket_cents',(select coalesce(round(avg(c.cents)),0) from credit c where c.created_at>=v_from),
        'avg_installments',(select coalesce(round(avg(c.installment_count),1),0) from credit c where c.created_at>=v_from),
        'by_hour',coalesce((select jsonb_object_agg(h,n) from (select extract(hour from submitted_at at time zone 'America/Sao_Paulo')::integer h,count(*) n
          from proposals where submitted_at>=v_from group by 1) q),'{}'::jsonb),
        'by_weekday',coalesce((select jsonb_object_agg(w,n) from (select extract(dow from submitted_at at time zone 'America/Sao_Paulo')::integer w,count(*) n
          from proposals where submitted_at>=v_from group by 1) q),'{}'::jsonb)
      ) end)
  );
end;
$$;

create or replace function public.record_data_export(p_scope text,p_filters text[],p_row_count integer,
  p_full_document boolean default false,p_operator_store uuid default null,p_period jsonb default '{}'::jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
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
$$;

revoke all on function public.store_sales_report(date,date,boolean) from public,anon,authenticated,service_role;
grant execute on function public.store_sales_report(date,date,boolean) to authenticated;
notify pgrst,'reload schema';
