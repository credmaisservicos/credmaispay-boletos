-- Scalar search/filter arguments only: customer/protocol joins precede counts and paging.
-- The invoker's RLS stays in force for payouts and every optional context join.
create function private.payout_search_data(
 p_operator boolean,p_page integer,p_query text,p_statuses text[],p_source text,
 p_store_id uuid,p_from date,p_to date,p_export boolean
)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
 v_store uuid;v_result jsonb;v_count bigint;v_size integer;
 v_limit integer:=case when p_operator then 20000 else 10000 end;
 v_oldest boolean:=p_operator and not p_export and p_statuses=array['pending']::text[];
 v_digits text:=regexp_replace(coalesce(p_query,''),'[^0-9]','','g');
begin
 if auth.uid() is null then raise exception 'session required' using errcode='42501';end if;
 if p_operator then
  if not coalesce(private.is_operator(),false) then raise exception 'operator access required' using errcode='42501';end if;
  v_store:=p_store_id;
 else
  v_store:=private.current_store_id();
  if v_store is null or not coalesce(private.store_can('financeiro'),false)
   or not exists(select 1 from public.stores where id=v_store and active)
   or coalesce(public.store_billing_block(v_store),true)
   or (p_store_id is not null and p_store_id<>v_store) then
   raise exception 'store financial access required' using errcode='42501';
  end if;
 end if;
 if p_operator is null or p_export is null or p_page is null or p_page not between 1 and 1000000
 or p_query is null or length(p_query)>100
 or (p_statuses is not null and (not (p_statuses<@array['pending','processing','failed','completed','cancelled']::text[]) or array_position(p_statuses,null) is not null))
 or (p_source is not null and p_source not in('entry','installment','agreement'))
 or (p_from is not null and not isfinite(p_from)) or (p_to is not null and not isfinite(p_to))
 or (p_from is not null and p_to is not null and p_to<p_from) then
  raise exception 'invalid payout filters' using errcode='22023';
 end if;
 v_size:=case when p_export then v_limit when p_operator then 100 else 50 end;
 with filtered as materialized (
  select p.id,p.store_id,p.sale_id,p.source,p.installment_id,p.amount_cents,p.gross_cents,p.commission_cents,
   p.status,p.created_at,p.completed_at,p.attempts,p.last_error_code,p.provider_transfer_id,p.processing_started_at,
   a.id application_id,a.customer_id,a.protocol,c.full_name customer_name,i.installment_number,
   st.name store_name,st.payout_method
  from public.store_payouts p
  left join public.sales s on s.id=p.sale_id and s.store_id=p.store_id
  left join public.applications a on a.id=s.application_id and a.store_id=p.store_id
  left join public.customers c on c.id=a.customer_id and c.store_id=p.store_id
  left join public.installments i on i.id=p.installment_id and i.store_id=p.store_id
  left join public.stores st on st.id=p.store_id
  where (v_store is null or p.store_id=v_store)
   and (p_statuses is null or p.status=any(p_statuses)) and (p_source is null or p.source=p_source)
   and (p_from is null or p.created_at>=p_from::timestamp at time zone 'America/Sao_Paulo')
   and (p_to is null or p.created_at<(p_to+1)::timestamp at time zone 'America/Sao_Paulo')
   and (p_query='' or position(lower(p_query) in lower(coalesce(c.full_name,'')))>0
    or position(lower(p_query) in lower(coalesce(a.protocol,'')))>0
    or (not p_operator and length(v_digits)>=3 and position(v_digits in coalesce(c.cpf,''))>0))
 ), totals as (
  select count(*) n,coalesce(sum(amount_cents),0) cents from filtered
 ), current_page as (
  select case when p_export then 1 else least(p_page,greatest(1,(n+v_size-1)/v_size)) end n from totals
 ), page as (
  select * from filtered order by case when v_oldest then created_at end asc,
   case when not coalesce(v_oldest,false) then created_at end desc,
   case when p_operator then id end asc,case when not p_operator then id end desc
  limit v_size offset ((select n from current_page)-1)*v_size
 ), per_customer as (
  select customer_id,coalesce(max(customer_name),'Cliente') customer_name,
   (array_agg(application_id order by application_id))[1] application_id,
   sum(amount_cents) amount_cents,count(*) payout_count
  from filtered where not p_operator group by customer_id
 ), customer_page as (
  select * from per_customer order by amount_cents desc,customer_id nulls last limit 10
 ) select jsonb_build_object('count',t.n,'amount_cents',t.cents,'page',(select n from current_page),
  'rows',coalesce((select jsonb_agg(case when p_operator then to_jsonb(p)-'customer_id'
   else to_jsonb(p)-array['customer_id','attempts','last_error_code','provider_transfer_id','processing_started_at','store_name','payout_method'] end
   order by case when v_oldest then p.created_at end asc,case when not coalesce(v_oldest,false) then p.created_at end desc,
   case when p_operator then p.id end asc,case when not p_operator then p.id end desc) from page p),'[]'::jsonb),
  'by_customer',coalesce((select jsonb_agg(to_jsonb(c)-'customer_id' order by c.amount_cents desc,c.customer_id nulls last) from customer_page c),'[]'::jsonb))
 into v_result from totals t;
 v_count:=(v_result->>'count')::bigint;
 if p_export and v_count>v_limit then raise exception 'payout export exceeds % rows; narrow filters',v_limit using errcode='54000';end if;
 return v_result;
end $$;
revoke all on function private.payout_search_data(boolean,integer,text,text[],text,uuid,date,date,boolean) from public,anon;
-- The shared invoker helper repeats native authorization itself; no privileged/RLS-bypassing wrapper.
grant execute on function private.payout_search_data(boolean,integer,text,text[],text,uuid,date,date,boolean) to authenticated;

create function public.store_payout_page(p_page integer default 1,p_query text default '',p_statuses text[] default null,p_source text default null,p_from date default null,p_to date default null,p_export boolean default false)
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.payout_search_data(false,p_page,p_query,p_statuses,p_source,null,p_from,p_to,p_export);
$$;
create function public.operator_payout_page(p_page integer default 1,p_query text default '',p_statuses text[] default null,p_store_id uuid default null,p_from date default null,p_to date default null,p_export boolean default false)
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.payout_search_data(true,p_page,p_query,p_statuses,null,p_store_id,p_from,p_to,p_export);
$$;
revoke all on function public.store_payout_page(integer,text,text[],text,date,date,boolean) from public,anon;
revoke all on function public.operator_payout_page(integer,text,text[],uuid,date,date,boolean) from public,anon;
grant execute on function public.store_payout_page(integer,text,text[],text,date,date,boolean) to authenticated;
grant execute on function public.operator_payout_page(integer,text,text[],uuid,date,date,boolean) to authenticated;
notify pgrst,'reload schema';
