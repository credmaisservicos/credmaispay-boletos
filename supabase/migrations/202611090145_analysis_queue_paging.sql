create function public.operator_analysis_queue(p_page integer default 1,p_filter text default 'todos',p_query text default '',p_store uuid default null,p_min bigint default null,p_max bigint default null,p_mine boolean default false,p_order text default 'espera')
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_uid uuid:=auth.uid();v jsonb;v_digits text;v_target integer;
begin
 if not private.is_operator() then raise exception 'operator required' using errcode='42501';end if;
 if p_filter is null or p_filter not in('todos','na-loja','aguardando','em-analise','informacao') or p_query is null or length(p_query)>100
 or p_order is null or p_order not in('espera','maior','menor','recentes') or p_mine is null then raise exception 'invalid queue filter' using errcode='22023';end if;
 select coalesce(response_target_minutes,30) into v_target from public.platform_settings where singleton;
 v_digits:=regexp_replace(p_query,'[^0-9]','','g');
 with base as materialized (
  select a.id,a.protocol,a.status,a.store_id,a.customer_id,a.proposed_sale_amount_cents,a.proposed_installment_count,a.proposed_installment_cents,
   a.proposed_payment_frequency,a.sale_description,a.customer_waiting,a.submitted_at,a.created_at,
   c.full_name customer_name,c.cpf,s.name store_name,x.user_id assigned_to,ai.recommendation,
   (a.status='submitted' and coalesce(a.submitted_at,a.created_at)<now()-make_interval(mins=>coalesce(v_target,30))) late
  from public.applications a join public.customers c on c.id=a.customer_id and c.store_id=a.store_id
  join public.stores s on s.id=a.store_id
  left join public.application_assignments x on x.application_id=a.id
  left join public.application_ai_reviews ai on ai.application_id=a.id
  where a.status in('submitted','in_review','needs_information')
 ), searched as materialized (
  select * from base where (p_store is null or store_id=p_store) and (p_min is null or proposed_sale_amount_cents>=p_min)
  and (p_max is null or proposed_sale_amount_cents<=p_max) and (not p_mine or assigned_to=v_uid)
  and (p_query='' or strpos(lower(customer_name),lower(p_query))>0 or strpos(lower(protocol),lower(p_query))>0
   or strpos(lower(store_name),lower(p_query))>0 or (length(v_digits)>=3 and strpos(cpf,v_digits)>0))
 ), filtered as materialized (
  select * from searched where case p_filter when 'todos' then true when 'na-loja' then customer_waiting and status='submitted'
   when 'aguardando' then status='submitted' when 'em-analise' then status='in_review' when 'informacao' then status='needs_information' else false end
 ), totals as(select count(*) n,greatest(1,ceil(count(*)::numeric/40)::int) pages from filtered),
 numbered as (
  select *,row_number() over(order by
   case when p_order='espera' then case when customer_waiting and status='submitted' then 0 else 1 end end,
   case when p_order='maior' then proposed_sale_amount_cents end desc,
   case when p_order='menor' then proposed_sale_amount_cents end,
   case when p_order='recentes' then coalesce(submitted_at,created_at) end desc,
   coalesce(submitted_at,created_at),id) rn from filtered
 ), page as(select * from numbered where rn>(greatest(1,least(coalesce(p_page,1), (select pages from totals)))-1)*40
  and rn<=greatest(1,least(coalesce(p_page,1),(select pages from totals)))*40)
 select jsonb_build_object('count',(select n from totals),'page_count',(select pages from totals),
  'page',greatest(1,least(coalesce(p_page,1),(select pages from totals))),
  'total_open',(select count(*) from base),'late_count',(select count(*) from base where late),
  'late_waiting_count',(select count(*) from base where late and customer_waiting),
  'waiting_count',(select count(*) from base where customer_waiting and status='submitted'),
  'open_counts',jsonb_build_object('aguardando',(select count(*) from base where status='submitted'),'em-analise',(select count(*) from base where status='in_review'),'informacao',(select count(*) from base where status='needs_information')),
  'counts',jsonb_build_object('todos',(select count(*) from searched),'na-loja',(select count(*) from searched where customer_waiting and status='submitted'),
   'aguardando',(select count(*) from searched where status='submitted'),'em-analise',(select count(*) from searched where status='in_review'),'informacao',(select count(*) from searched where status='needs_information')),
  'items',coalesce((select jsonb_agg(to_jsonb(p)-'cpf'-'rn' order by rn) from page p),'[]'::jsonb)) into v;
 return v;
end$$;
revoke all on function public.operator_analysis_queue(integer,text,text,uuid,bigint,bigint,boolean,text) from public,anon;
grant execute on function public.operator_analysis_queue(integer,text,text,uuid,bigint,bigint,boolean,text) to authenticated;
