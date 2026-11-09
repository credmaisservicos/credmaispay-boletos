-- Read-only reporting. Every aggregate has one row per entity before summing money.
create index commercial_quotes_page_idx on public.store_quotations(store_id,created_at desc,id desc);
create index commercial_interests_page_idx on public.customer_purchase_interests(store_id,created_at desc,id desc);
create index commercial_interests_cpf_page_idx on public.customer_purchase_interests(cpf,created_at desc,id desc);
create index commercial_aftersales_page_idx on public.store_aftersale_events(store_id,sale_id,created_at desc,id desc);

create function public.store_interests_page(p_page integer default 1,p_query text default '',p_stage text default '',p_from date default null,p_until date default null,p_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_store uuid:=private.store_modules_access(); v_result jsonb;
begin
 with filtered as materialized (
 select i.id,i.store_id,i.contact_name,i.contact_phone,i.contact_shared_at,i.description,i.amount_cents,i.entry_cents,i.installment_count,i.payment_frequency,i.stage,i.created_at,
 c.id customer_id,coalesce(c.full_name,'Cliente ainda sem cadastro nesta loja') customer_name
 from public.customer_purchase_interests i
 left join lateral (select c.id,c.full_name from public.customers c where c.store_id=v_store and c.cpf=i.cpf and c.archived_at is null and (private.store_sees_all() or private.crm_can_customer(c.id)) order by c.id limit 1)c on true
 where i.store_id=v_store and (private.store_sees_all() or c.id is not null)
 and (p_id is null or i.id=p_id) and (coalesce(p_stage,'')='' or i.stage=p_stage)
 and (p_from is null or i.created_at >= p_from::timestamp at time zone 'America/Sao_Paulo')
 and (p_until is null or i.created_at < (p_until+1)::timestamp at time zone 'America/Sao_Paulo')
 and (coalesce(p_query,'')='' or i.description ilike '%'||left(p_query,80)||'%' or i.contact_name ilike '%'||left(p_query,80)||'%')
 ), page as(select * from filtered order by created_at desc,id desc offset (greatest(1,least(coalesce(p_page,1),1000000))-1)*20 limit 20)
 select jsonb_build_object('total',(select count(*) from filtered),'items',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id desc) from page),'[]'::jsonb)) into v_result;
 return v_result;
end;$$;
revoke all on function public.store_interests_page(integer,text,text,date,date,uuid) from public,anon;
grant execute on function public.store_interests_page(integer,text,text,date,date,uuid) to authenticated;

create function public.customer_interests_page(p_token text,p_page integer default 1,p_query text default '',p_stage text default '',p_from date default null,p_until date default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_cpf text:=private.customer_session_cpf(p_token);v_result jsonb;
begin
 if v_cpf is null then return null; end if;
 with filtered as materialized (
 select i.id,i.store_id,s.name store_name,i.description,i.amount_cents,i.entry_cents,i.installment_count,i.payment_frequency,i.stage,i.created_at
 from public.customer_purchase_interests i join public.stores s on s.id=i.store_id
 where i.cpf=v_cpf and (coalesce(p_stage,'')='' or i.stage=p_stage)
 and (p_from is null or i.created_at>=p_from::timestamp at time zone 'America/Sao_Paulo')
 and (p_until is null or i.created_at<(p_until+1)::timestamp at time zone 'America/Sao_Paulo')
 and (coalesce(p_query,'')='' or i.description ilike '%'||left(p_query,80)||'%' or s.name ilike '%'||left(p_query,80)||'%')
 ), page as(select * from filtered order by created_at desc,id desc offset (greatest(1,least(coalesce(p_page,1),1000000))-1)*20 limit 20)
 select jsonb_build_object('total',(select count(*) from filtered),'items',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id desc) from page),'[]'::jsonb)) into v_result;
 return v_result;
end;$$;
revoke all on function public.customer_interests_page(text,integer,text,text,date,date) from public;
grant execute on function public.customer_interests_page(text,integer,text,text,date,date) to anon,authenticated;

create function public.commercial_funnel(p_from date,p_until date,p_store uuid default null,p_seller uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_store uuid; v_operator boolean:=coalesce(private.operator_can('finance'),false); v_all boolean; v_result jsonb;
begin
 if p_from is null or p_until is null or not isfinite(p_from) or not isfinite(p_until) or p_until<p_from or p_until-p_from>3660 then raise exception 'invalid reporting period' using errcode='22023'; end if;
 if v_operator then v_store:=p_store; v_all:=true;
 else
  v_store:=private.store_modules_access();v_all:=private.store_can('financeiro') and private.store_sees_all();
  if p_store is not null and p_store<>v_store then raise exception 'store access denied' using errcode='42501';end if;
  if not v_all and p_seller is not null and p_seller<>(select auth.uid()) then raise exception 'seller access denied' using errcode='42501';end if;
 end if;
 with interests as materialized (
 select i.* from public.customer_purchase_interests i where (v_store is null or i.store_id=v_store)
 and (v_operator or v_all or exists(select 1 from public.customers c where c.store_id=i.store_id and c.cpf=i.cpf and private.crm_can_customer(c.id) and (c.created_by=(select auth.uid()) or exists(select 1 from public.applications own_app where own_app.customer_id=c.id and own_app.created_by=(select auth.uid())))))
 -- Interests have no seller attribution: a seller filter includes only explicit quotation links.
 and (p_seller is null or exists(select 1 from public.store_quotations q where q.interest_id=i.id and q.created_by=p_seller))
 ), quotes as materialized (
 select q.* from public.store_quotations q where (v_store is null or q.store_id=v_store) and (v_operator or v_all or q.created_by=(select auth.uid())) and (p_seller is null or q.created_by=p_seller)
 ), apps as materialized (
 select a.* from public.applications a where (v_store is null or a.store_id=v_store) and (v_operator or (private.crm_can_application(a.id) and (v_all or a.created_by=(select auth.uid())))) and (p_seller is null or a.created_by=p_seller)
 ), approvals as materialized (
 select d.application_id,min(d.created_at) approved_at from public.application_decisions d where d.action='approved' and exists(select 1 from apps a where a.id=d.application_id) group by d.application_id
 ), sales as materialized (
 select s.* from public.sales s where s.status<>'cancelled' and exists(select 1 from apps a where a.id=s.application_id)
 ), cohort as materialized (
 select i.id,
 exists(select 1 from quotes q where q.interest_id=i.id) quoted,
 exists(select 1 from quotes q join apps a on a.id=q.application_id where q.interest_id=i.id) proposed,
 exists(select 1 from quotes q join approvals a on a.application_id=q.application_id where q.interest_id=i.id) approved,
 exists(select 1 from quotes q join sales s on s.application_id=q.application_id where q.interest_id=i.id) sold
 from interests i where (i.created_at at time zone 'America/Sao_Paulo')::date between p_from and p_until
 )
 select jsonb_build_object(
 'interests',(select count(*) from interests where (created_at at time zone 'America/Sao_Paulo')::date between p_from and p_until),
 'quotes',(select count(*) from quotes where (created_at at time zone 'America/Sao_Paulo')::date between p_from and p_until),
 'proposals',(select count(*) from apps where (created_at at time zone 'America/Sao_Paulo')::date between p_from and p_until),
 'approved',(select count(*) from approvals where (approved_at at time zone 'America/Sao_Paulo')::date between p_from and p_until),
 'sales',(select count(*) from sales where (created_at at time zone 'America/Sao_Paulo')::date between p_from and p_until),
 'sales_cents',(select coalesce(sum(sale_amount_cents),0) from sales where (created_at at time zone 'America/Sao_Paulo')::date between p_from and p_until),
 'cohort',jsonb_build_object('interests',(select count(*) from cohort),'quotes',(select count(*) from cohort where quoted),'proposals',(select count(*) from cohort where proposed),'approved',(select count(*) from cohort where approved),'sales',(select count(*) from cohort where sold))
 ) into v_result;
 return v_result;
end;$$;
revoke all on function public.commercial_funnel(date,date,uuid,uuid) from public,anon;
grant execute on function public.commercial_funnel(date,date,uuid,uuid) to authenticated;

create function public.store_quotations_page(p_page integer default 1,p_query text default '',p_stage text default '',p_from date default null,p_until date default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_store uuid:=private.store_modules_access();v_result jsonb;
begin
 with filtered as materialized (
 select q.*,c.full_name customer_name,coalesce(i.stage='cancelled',false) cancelled_interest
 from public.store_quotations q join public.customers c on c.id=q.customer_id and c.store_id=q.store_id
 left join public.customer_purchase_interests i on i.id=q.interest_id
 where q.store_id=v_store and (private.store_sees_all() or q.created_by=(select auth.uid()))
 and (coalesce(p_stage,'')='' or q.stage=p_stage)
 and (p_from is null or q.created_at>=p_from::timestamp at time zone 'America/Sao_Paulo')
 and (p_until is null or q.created_at<(p_until+1)::timestamp at time zone 'America/Sao_Paulo')
 and (coalesce(p_query,'')='' or q.description ilike '%'||left(p_query,80)||'%' or c.full_name ilike '%'||left(p_query,80)||'%')
 ), page as(select * from filtered order by created_at desc,id desc offset (greatest(1,least(coalesce(p_page,1),1000000))-1)*20 limit 20)
 select jsonb_build_object('total',(select count(*) from filtered),'items',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id desc) from page),'[]'::jsonb)) into v_result;
 return v_result;
end;$$;
revoke all on function public.store_quotations_page(integer,text,text,date,date) from public,anon;
grant execute on function public.store_quotations_page(integer,text,text,date,date) to authenticated;
