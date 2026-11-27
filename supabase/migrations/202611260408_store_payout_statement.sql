create function private.store_payout_statement_rows(p_query text,p_statuses text[],p_source text,p_from date,p_to date,
  p_basis text,p_late boolean,p_export boolean,p_at timestamptz,p_before_at timestamptz,p_before_id uuid)
returns table(id uuid,store_id uuid,sale_id uuid,source text,installment_id uuid,amount_cents bigint,gross_cents bigint,
  commission_cents bigint,status text,created_at timestamptz,completed_at timestamptz,expected_at timestamptz,is_late boolean,
  application_id uuid,customer_id uuid,customer_name text,protocol text,installment_number integer)
language plpgsql stable security invoker set search_path='' as $$
declare
  v_store uuid:=(select private.current_store_id());
  v_digits text:=regexp_replace(coalesce(p_query,''),'[^0-9]','','g');
  v_from timestamptz:=p_from::timestamp at time zone 'America/Sao_Paulo';
  v_to timestamptz:=(p_to+1)::timestamp at time zone 'America/Sao_Paulo';
begin
  if v_store is null or not (select private.store_can('repasses_ler')) or coalesce(public.store_billing_block(v_store),true)
    or (p_export and not (select private.store_can('financeiro_exportar'))) then raise exception 'payout scope required' using errcode='42501'; end if;
  if p_query is null or length(p_query)>100 or p_basis is null or p_basis not in ('geracao','credito') or p_late is null or p_export is null
    or p_at is null or not isfinite(p_at) or (p_before_at is null)<>(p_before_id is null) or not coalesce(isfinite(p_before_at),true)
    or (p_statuses is not null and (not (p_statuses<@array['awaiting_approval','pending','processing','failed','completed','cancelled']::text[]) or array_position(p_statuses,null) is not null))
    or p_source not in ('advance','entry','installment','agreement') or not coalesce(isfinite(p_from),true) or not coalesce(isfinite(p_to),true) or p_from>p_to then
    raise exception 'invalid payout statement filters' using errcode='22023';
  end if;
  return query
  select p.id,p.store_id,p.sale_id,p.source,p.installment_id,p.amount_cents,p.gross_cents,p.commission_cents,
    p.status,p.created_at,p.completed_at,x.expected,y.late,a.id,a.customer_id,c.full_name,a.protocol,i.installment_number
  from public.store_payouts p
  left join public.sales s on s.id=p.sale_id and s.store_id=p.store_id
  left join public.applications a on a.id=s.application_id and a.store_id=p.store_id
  left join public.customers c on c.id=a.customer_id and c.store_id=p.store_id
  left join public.installments i on i.id=p.installment_id and i.store_id=p.store_id
  cross join lateral (select p.approved_at+interval '24 hours' as expected,
    case when p_basis='credito' then p.completed_at else p.created_at end as filtered_at) x
  cross join lateral (select coalesce(case when p.status='completed' then p.completed_at>x.expected
    when p.status in ('pending','processing','failed') then p_at>x.expected else false end,false) as late) y
  where p.store_id=v_store and p.created_at<=p_at and (p_before_at is null or (p.created_at,p.id)<(p_before_at,p_before_id))
    and (p_statuses is null or p.status=any(p_statuses)) and (p_source is null or p.source=p_source)
    and (p_basis='geracao' or (p.status='completed' and x.filtered_at is not null))
    and (v_from is null or x.filtered_at>=v_from) and (v_to is null or x.filtered_at<v_to)
    and (not p_late or y.late)
    and (p_query='' or strpos(lower(coalesce(c.full_name,'')),lower(p_query))>0 or strpos(lower(coalesce(a.protocol,'')),lower(p_query))>0
      or (length(v_digits)>=3 and strpos(coalesce(c.cpf,''),v_digits)>0));
end;
$$;

create function public.store_payout_statement(p_page integer,p_query text,p_statuses text[],p_source text,p_from date,p_to date,p_basis text,p_late boolean)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
  if p_page is null or p_page not between 1 and 1000000 then raise exception 'invalid payout page' using errcode='22023'; end if;
  return (
    with filtered as materialized (
      select * from private.store_payout_statement_rows(p_query,p_statuses,p_source,p_from,p_to,p_basis,p_late,false,now(),null,null)
    ), totals as (
      select count(*) as n,coalesce(sum(amount_cents),0) as cents,least(p_page,greatest(1,(count(*)+49)/50)) as page from filtered
    ), chosen as (
      select * from filtered order by created_at desc,id desc limit 50 offset (select (page-1)*50 from totals)
    ), customers as (
      select customer_id,coalesce(max(customer_name),'Cliente') as customer_name,(array_agg(application_id order by application_id))[1] as application_id,
        sum(amount_cents) as amount_cents,count(*) as payout_count
      from filtered group by customer_id order by amount_cents desc,customer_id nulls last limit 10
    ) select jsonb_build_object('count',t.n,'amount_cents',t.cents,'page',t.page,
      'rows',coalesce((select jsonb_agg(to_jsonb(c)-'customer_id' order by c.created_at desc,c.id desc) from chosen c),'[]'::jsonb),
      'by_customer',coalesce((select jsonb_agg(to_jsonb(c)-'customer_id' order by c.amount_cents desc,c.customer_id nulls last) from customers c),'[]'::jsonb))
    from totals t
  );
end;
$$;

create function public.store_payout_statement_export(p_query text,p_statuses text[],p_source text,p_from date,p_to date,
  p_basis text,p_late boolean,p_at timestamptz,p_before_at timestamptz,p_before_id uuid,p_manifest boolean)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare v_at timestamptz:=coalesce(p_at,now());
begin
  if p_manifest is null or (p_manifest and (p_before_at is not null or p_before_id is not null)) then
    raise exception 'invalid payout export cursor' using errcode='22023';
  end if;
  if p_manifest then
    return (
      select jsonb_build_object('at',v_at,'count',count(*),'amount_cents',coalesce(sum(r.amount_cents),0),
        'digest',encode(sha256(convert_to(coalesce(string_agg(encode(sha256(convert_to((to_jsonb(r)-'customer_id')::text,'UTF8')),'hex'),'' order by r.created_at desc,r.id desc),''),'UTF8')),'hex'))
      from private.store_payout_statement_rows(p_query,p_statuses,p_source,p_from,p_to,p_basis,p_late,true,v_at,null,null) r
    );
  end if;
  return (
    select jsonb_build_object('at',v_at,'rows',coalesce(jsonb_agg(jsonb_build_object(
      'row',to_jsonb(r)-'customer_id','digest',encode(sha256(convert_to((to_jsonb(r)-'customer_id')::text,'UTF8')),'hex')) order by r.created_at desc,r.id desc),'[]'::jsonb))
    from (select * from private.store_payout_statement_rows(p_query,p_statuses,p_source,p_from,p_to,p_basis,p_late,true,v_at,p_before_at,p_before_id)
      order by created_at desc,id desc limit 1000) r
  );
end;
$$;

revoke all on function private.store_payout_statement_rows(text,text[],text,date,date,text,boolean,boolean,timestamptz,timestamptz,uuid),
  public.store_payout_statement(integer,text,text[],text,date,date,text,boolean),
  public.store_payout_statement_export(text,text[],text,date,date,text,boolean,timestamptz,timestamptz,uuid,boolean)
  from public,anon,authenticated,service_role;
grant execute on function private.store_payout_statement_rows(text,text[],text,date,date,text,boolean,boolean,timestamptz,timestamptz,uuid),
  public.store_payout_statement(integer,text,text[],text,date,date,text,boolean),
  public.store_payout_statement_export(text,text[],text,date,date,text,boolean,timestamptz,timestamptz,uuid,boolean) to authenticated;
notify pgrst,'reload schema';
