create index sales_created_id_idx on public.sales(created_at desc,id desc);

create function public.operator_sales_page(
  p_today date, p_store_id uuid default null, p_status text default null,
  p_from date default null, p_until date default null, p_query text default null,
  p_page integer default 1, p_export boolean default false,
  p_after_created_at timestamptz default null, p_after_id uuid default null
)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  v_export boolean := p_export is true;
  v_query text := lower(btrim(left(p_query,100)));
  v_digits text := regexp_replace(v_query,'[^0-9]','','g');
  v_start timestamptz := p_from::timestamp at time zone 'America/Sao_Paulo';
  v_end timestamptz := (p_until+1)::timestamp at time zone 'America/Sao_Paulo';
begin
  if not (select private.operator_can('finance')) and (v_export or not (select private.operator_can('credit'))) then
    raise exception 'operator sales access required' using errcode='42501';
  end if;
  if p_today is null or (p_after_created_at is null)<>(p_after_id is null)
    or (p_after_id is not null and not v_export) or (p_status is not null and p_status not in ('active','cancelled')) then
    raise exception 'invalid sales filters or cursor' using errcode='22023';
  end if;
  if length(v_query)<2 then v_query := null; end if;

  return (
    with filtered as not materialized (
      select s.id,s.store_id,s.application_id,s.status,s.sale_amount_cents,s.entry_cents,s.installment_count,
        s.total_installments_cents,s.entry_status,s.created_at,
        coalesce(c.full_name,'Cliente') as "customerName",coalesce(a.protocol,'') as protocol,coalesce(st.name,'Loja') as "storeName"
      from public.sales s
      left join public.applications a on a.id=s.application_id and a.store_id=s.store_id
      left join public.customers c on c.id=a.customer_id and c.store_id=s.store_id
      left join public.stores st on st.id=s.store_id
      where (p_store_id is null or s.store_id=p_store_id)
        and (p_status is null or s.status=p_status)
        and (v_start is null or s.created_at>=v_start)
        and (v_end is null or s.created_at<v_end)
        and (v_query is null or strpos(lower(c.full_name),v_query)>0 or strpos(lower(a.protocol),v_query)>0
          or (length(v_digits)>=3 and strpos(c.cpf,v_digits)>0))
    ), page_rows as materialized (
      select f.* from filtered f
      where p_after_id is null or (f.created_at,f.id)<(p_after_created_at,p_after_id)
      order by f.created_at desc,f.id desc
      limit case when v_export then 500 else 50 end
      offset case when v_export then 0 else (greatest(1,least(coalesce(p_page,1),100000))-1)::bigint*50 end
    )
    select jsonb_build_object(
      'total',case when v_export then null else (select count(*) from filtered) end,
      'rows',coalesce(jsonb_agg(to_jsonb(p)||jsonb_build_object(
        'paidCount',parts.paid,'overdueCount',parts.overdue,'openCents',parts.open_cents
      ) order by p.created_at desc,p.id desc),'[]'::jsonb)
    )
    from page_rows p
    cross join lateral (
      select count(*) filter(where i.status='paid') as paid,
        count(*) filter(where i.status not in ('paid','cancelled') and i.due_on<p_today) as overdue,
        coalesce(sum(i.amount_cents) filter(where i.status not in ('paid','cancelled')),0) as open_cents
      from public.installments i where i.sale_id=p.id and i.store_id=p.store_id
    ) parts
  );
end;
$$;

revoke all on function public.operator_sales_page(date,uuid,text,date,date,text,integer,boolean,timestamptz,uuid) from public,anon,service_role;
grant execute on function public.operator_sales_page(date,uuid,text,date,date,text,integer,boolean,timestamptz,uuid) to authenticated;
notify pgrst,'reload schema';
