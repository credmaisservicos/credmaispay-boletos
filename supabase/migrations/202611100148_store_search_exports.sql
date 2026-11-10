-- One authorized source for the aftersales screen and CSV; no UUID lists in query URLs.
create function public.store_aftersales_page(
 p_page integer default 1,p_query text default '',p_stage text default '',p_from date default null,
 p_until date default null,p_id uuid default null,p_page_size integer default 20
)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare v_store uuid:=private.current_store_id();v_result jsonb;
begin
 if auth.uid() is null or v_store is null or not coalesce(private.store_can('vender'),false)
 or not exists(select 1 from public.stores where id=v_store and active) or public.store_billing_block(v_store) then
  raise exception 'store selling access required' using errcode='42501';
 end if;
 if p_page is null or p_page not between 1 and 1000000 or p_page_size is null or p_page_size not between 1 and 5001
 or p_query is null or length(p_query)>80 or p_stage is null or p_stage not in('','active','paid','cancelled')
 or (p_from is not null and not isfinite(p_from)) or (p_until is not null and not isfinite(p_until))
 or (p_from is not null and p_until is not null and p_until<p_from) then
  raise exception 'invalid aftersales filters' using errcode='22023';
 end if;
 with visible as not materialized (
  select s.id,s.application_id,s.sale_amount_cents::text sale_amount_cents,s.status,s.created_at,
   a.protocol,a.sale_description description,a.customer_id,c.full_name customer_name,e.kind aftersale_kind,e.scheduled_on
  from public.sales s join public.applications a on a.id=s.application_id and a.store_id=v_store
  join public.customers c on c.id=a.customer_id and c.store_id=v_store
  left join lateral(select kind,scheduled_on from public.store_aftersale_events where store_id=v_store and sale_id=s.id order by created_at desc,id desc limit 1)e on true
  where s.store_id=v_store
 ), filtered as materialized (
  select * from visible v where (p_query='' or v.description ilike '%'||p_query||'%' or v.protocol ilike '%'||p_query||'%' or v.customer_name ilike '%'||p_query||'%')
  and (p_stage='' or v.status=p_stage)
  and (p_from is null or v.created_at>=p_from::timestamp at time zone 'America/Sao_Paulo')
  and (p_until is null or v.created_at<(p_until+1)::timestamp at time zone 'America/Sao_Paulo')
 ), page as (
  select * from filtered order by created_at desc,id desc limit p_page_size offset (p_page::bigint-1)*p_page_size
 ) select jsonb_build_object('total',(select count(*) from filtered),
  'items',coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc,p.id desc) from page p),'[]'::jsonb),
  'focused',(select to_jsonb(v) from visible v where v.id=p_id)) into v_result;
 return v_result;
end $$;
revoke all on function public.store_aftersales_page(integer,text,text,date,date,uuid,integer) from public,anon;
grant execute on function public.store_aftersales_page(integer,text,text,date,date,uuid,integer) to authenticated;

-- Replace only this branch of the installed definition, retaining independent changes to other modules.
do $migration$
declare
 definition text:=pg_get_functiondef('public.module_export(text,jsonb)'::regprocedure);
 branch_start text:=' elsif p_module=''loja_pos-venda'' then';
 branch_end text:=' elsif p_module in(''operador_funil'',''loja_funil'') then';
 start_at integer;end_at integer;
begin
 start_at:=strpos(definition,branch_start);end_at:=strpos(definition,branch_end);
 if start_at=0 or end_at<=start_at then raise exception 'module_export aftersales branch not found; migration stopped';end if;
 execute substring(definition from 1 for start_at-1)||$branch$
 elsif p_module='loja_pos-venda' then
  v_page:=public.store_aftersales_page(1,v_query,v_stage,v_from,v_until,null,5001);
  v_result:=jsonb_build_object('count',(v_page->>'total')::bigint,'rows',v_page->'items');
$branch$||substring(definition from end_at);
end $migration$;
-- CREATE OR REPLACE retains module_export's existing security mode and ACL.
notify pgrst,'reload schema';
