create index application_decisions_store_final_date_idx on public.application_decisions(store_id,created_at)
  where action in ('approved','rejected');

create function private.network_report_units(p_from date,p_to date,p_store uuid)
returns uuid[] language plpgsql stable set search_path='' as $$
declare v_units uuid[];
begin
  select array_agg(u.store_id) into v_units from private.network_units() u where p_store is null or u.store_id=p_store;
  if v_units is null then raise exception 'network administration required for this report' using errcode='42501'; end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
    or p_from<date '0001-01-01' or p_to>date '9999-12-31' or p_from>p_to or p_to-p_from>1830 then
    raise exception 'invalid report period' using errcode='22023';
  end if;
  return v_units;
end;
$$;

create function public.store_network_comparison(p_from date,p_to date,p_store uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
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

create function public.export_store_network(p_from date,p_to date,p_store uuid,p_format text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_units uuid[]:=private.network_report_units(p_from,p_to,p_store);
  v_root uuid:=(select private.network_root_id());
  v_from timestamptz:=p_from::timestamp at time zone 'America/Sao_Paulo';
  v_to timestamptz:=(p_to+1)::timestamp at time zone 'America/Sao_Paulo';
  v_rows jsonb;
begin
  if p_format='csv' then
    v_rows:=public.store_network_comparison(p_from,p_to,p_store);
  elsif p_format='ofx' then
    if extract(year from (v_to-interval '1 second') at time zone 'UTC')>9999 then
      raise exception 'invalid OFX report period' using errcode='22023';
    end if;
    select coalesce(jsonb_agg(to_jsonb(credit) order by credit.completed_at,credit.id),'[]'::jsonb) into v_rows
    from (
      select p.id,p.store_id,s.name as store_name,p.source,p.completed_at,p.amount_cents::text as amount_cents
      from public.store_payouts p join public.stores s on s.id=p.store_id
      where p.store_id=any(v_units) and p.status='completed' and p.completed_at>=v_from and p.completed_at<v_to
      order by p.completed_at,p.id limit 5001
    ) credit;
    if jsonb_array_length(v_rows)>5000 then raise exception 'network ofx row limit exceeded' using errcode='54000'; end if;
  else raise exception 'invalid report format' using errcode='22023';
  end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_root,(select auth.uid()),'data.exported',jsonb_build_object('scope','unidades/rede','format',p_format,
    'from',p_from,'to',p_to,'unit_id',p_store,'row_count',jsonb_array_length(v_rows)));
  return jsonb_build_object('account_id',coalesce(p_store,v_root),'network',p_store is null,'rows',v_rows,
    'starts_at',to_char(v_from at time zone 'UTC','YYYYMMDDHH24MISS'),
    'ends_at',to_char((v_to-interval '1 second') at time zone 'UTC','YYYYMMDDHH24MISS'));
end;
$$;

revoke all on function private.network_report_units(date,date,uuid),public.store_network_comparison(date,date,uuid),
  public.export_store_network(date,date,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.store_network_comparison(date,date,uuid),public.export_store_network(date,date,uuid,text) to authenticated;
