CREATE OR REPLACE FUNCTION public.store_network_comparison(p_from date, p_to date, p_store uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_units uuid[]:=private.network_report_units(p_from,p_to,p_store);
  v_from timestamptz:=p_from::timestamp at time zone 'America/Sao_Paulo';
  v_to timestamptz:=(p_to+1)::timestamp at time zone 'America/Sao_Paulo';
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_rows jsonb;
begin
  select coalesce(jsonb_agg(to_jsonb(row_data) order by row_data.is_head_office desc,row_data.store_name,row_data.store_id),'[]'::jsonb)
  into v_rows
  from (
    select s.id as store_id,s.name as store_name,s.neighborhood,s.parent_store_id is null as is_head_office,
      credit.sale_count,credit.sale_cents,retail.retail_count,retail.retail_cents,decisions.decided_count,decisions.approved_count,
      advances.advance_count,advances.advance_cents,late.late_sales
    from public.stores s
    cross join lateral (
      select count(*) as sale_count,coalesce(sum(sale_amount_cents),0)::text as sale_cents
      from public.sales v where v.store_id=s.id and v.status in ('active','paid') and v.created_at>=v_from and v.created_at<v_to
    ) credit
    cross join lateral (
      select count(*) as retail_count,coalesce(sum(total_cents),0)::text as retail_cents
      from public.store_retail_sales r where r.store_id=s.id and r.paid_at>=v_from and r.paid_at<v_to
    ) retail
    cross join lateral (
      select count(*) as decided_count,count(*) filter(where d.action='approved') as approved_count
      from public.application_decisions d where d.store_id=s.id and d.action in ('approved','rejected') and d.created_at>=v_from and d.created_at<v_to
    ) decisions
    cross join lateral (
      select count(*) as advance_count,coalesce(sum(p.amount_cents),0)::text as advance_cents
      from public.store_payouts p where p.store_id=s.id and p.source='advance' and p.status='completed'
        and p.completed_at>=v_from and p.completed_at<v_to
    ) advances
    cross join lateral (
      select count(distinct i.sale_id) as late_sales
      from public.installments i join public.sales v on v.id=i.sale_id and v.store_id=i.store_id and v.status='active'
      where i.store_id=s.id and i.due_on between p_from and least(p_to,v_today-1) and i.status not in ('paid','cancelled')
        and i.agreement_id is null and i.written_off_at is null
    ) late
    where s.id=any(v_units)
  ) row_data;
  return v_rows;
end;
$$;
