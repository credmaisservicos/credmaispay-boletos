CREATE OR REPLACE FUNCTION public.store_overdue_customers(p_query text DEFAULT ''::text, p_min_days integer DEFAULT NULL::integer, p_min_cents bigint DEFAULT NULL::bigint, p_page integer DEFAULT 1, p_export boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $_$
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
    select s.application_id,private.collection_effective_due_on(i.due_on) as due_on,i.amount_cents
    from public.installments i join public.sales s on s.id=i.sale_id and s.store_id=i.store_id
    where i.store_id=v_store and s.status='active' and i.status not in ('paid','cancelled')
      and i.agreement_id is null and i.due_on<v_today and private.collection_effective_due_on(i.due_on)<v_today
    union all
    select s.application_id,private.collection_effective_due_on(i.due_on) as due_on,i.amount_cents
    from public.agreement_installments i join public.agreements a on a.id=i.agreement_id and a.store_id=i.store_id
    join public.sales s on s.id=a.sale_id and s.store_id=a.store_id
    where i.store_id=v_store and s.status='active' and a.status='active' and i.status not in ('paid','cancelled') and i.due_on<v_today and private.collection_effective_due_on(i.due_on)<v_today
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
$_$;
