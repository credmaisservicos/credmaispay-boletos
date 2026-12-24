-- Generated from supabase/sql-functions by scripts/sql-function-files.mjs. Grants and drops go below by hand.

-- function: public.operator_analysis_queue
CREATE OR REPLACE FUNCTION public.operator_analysis_queue(p_page integer DEFAULT 1, p_filter text DEFAULT 'todos'::text, p_query text DEFAULT ''::text, p_store uuid DEFAULT NULL::uuid, p_min bigint DEFAULT NULL::bigint, p_max bigint DEFAULT NULL::bigint, p_mine boolean DEFAULT false, p_order text DEFAULT 'espera'::text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_uid uuid:=auth.uid();v jsonb;v_digits text;v_target integer;
begin
 if not private.is_operator() then raise exception 'operator required' using errcode='42501';end if;
 if p_filter is null or p_filter not in('todos','todas','na-loja','aguardando','em-analise','informacao') or p_query is null or length(p_query)>100
 or p_order is null or p_order not in('espera','maior','menor','recentes') or p_mine is null
 or (p_min is not null and p_max is not null and p_min > p_max) then raise exception 'invalid queue filter: amount range is inverted' using errcode='22023';end if;
 select coalesce(response_target_minutes,30) into v_target from public.platform_settings where singleton;
 v_digits:=regexp_replace(p_query,'[^0-9]','','g');
 with base as materialized (
  select a.id,a.id application_id,a.protocol,a.status,a.store_id,a.customer_id,a.proposed_sale_amount_cents,a.proposed_installment_count,a.proposed_installment_cents,
   a.proposed_payment_frequency,a.sale_description,a.customer_waiting,a.submitted_at,a.created_at,a.origin,
   c.full_name customer_name,c.cpf,s.name store_name,x.user_id assigned_to,ai.recommendation,
   null::uuid sale_id,null::text contract_status,false::boolean contract_identity_required,null::text contract_stage,null::text delivery_status,
   (a.status='submitted' and coalesce(a.submitted_at,a.created_at)<now()-make_interval(mins=>coalesce(v_target,30))) late,
   'application'::text item_type
  from public.applications a join public.customers c on c.id=a.customer_id and c.store_id=a.store_id
  join public.stores s on s.id=a.store_id
  left join public.application_assignments x on x.application_id=a.id
  left join public.application_ai_reviews ai on ai.application_id=a.id
  where a.status in('submitted','in_review','needs_information')
 ), current_contract as materialized (
  select distinct on (sc.sale_id) sc.*
  from public.sale_contracts sc
  where sc.status <> 'cancelled'
  order by sc.sale_id,sc.created_at desc,sc.id desc
 ), contract_base as materialized (
  select cc.id,a.id application_id,a.protocol,'contract_pending'::text status,sale.store_id,a.customer_id,
   sale.sale_amount_cents proposed_sale_amount_cents,sale.installment_count proposed_installment_count,sale.installment_cents proposed_installment_cents,
   sale.payment_frequency,a.sale_description,false::boolean customer_waiting,cc.created_at,cc.created_at,a.origin,
   c.full_name customer_name,c.cpf,st.name store_name,assignment.user_id assigned_to,null::text recommendation,
   sale.id sale_id,cc.status contract_status,cc.identity_required contract_identity_required,
   case when cc.identity_required and not exists (
      select 1 from private.contract_identity_verifications evidence
      where evidence.sale_id=cc.sale_id and evidence.template_version=cc.template_version and evidence.body_sha256=cc.body_sha256
        and evidence.review_state='approved' and evidence.verified_at is not null
    ) then 'identidade'
    when delivery.status is not null then 'envio'
    else 'contrato' end contract_stage,
   delivery.status delivery_status,
   (cc.created_at<now()-make_interval(mins=>coalesce(v_target,30))) late,
   'contract'::text item_type
  from current_contract cc
  join public.sales sale on sale.id=cc.sale_id and sale.status='active'
  join public.applications a on a.id=sale.application_id and a.status='sale_completed'
  join public.customers c on c.id=a.customer_id and c.store_id=a.store_id
  join public.stores st on st.id=a.store_id
  left join public.application_assignments assignment on assignment.application_id=a.id
  left join lateral (
    select d.status from public.operational_deliveries d
    where d.kind='contract' and d.reference_id=sale.id
    order by d.updated_at desc,d.id desc limit 1
  ) delivery on true
  where cc.status='pending'
 ), all_rows as materialized (
  select * from base union all select * from contract_base
 ), searchable as materialized (
  select * from all_rows where (p_store is null or store_id=p_store) and (p_min is null or proposed_sale_amount_cents>=p_min)
   and (p_max is null or proposed_sale_amount_cents<=p_max) and (not p_mine or assigned_to=v_uid)
   and (p_query='' or strpos(lower(customer_name),lower(p_query))>0 or strpos(lower(protocol),lower(p_query))>0
    or strpos(lower(store_name),lower(p_query))>0 or (length(v_digits)>=3 and strpos(cpf,v_digits)>0))
 ), filtered as materialized (
  select * from searchable where (p_filter='todas' or item_type='application') and case p_filter when 'todos' then item_type='application'
   when 'todas' then true when 'na-loja' then customer_waiting and status='submitted'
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
  'counts',jsonb_build_object('todos',(select count(*) from searchable where item_type='application'),'todas',(select count(*) from searchable),
   'na-loja',(select count(*) from searchable where item_type='application' and customer_waiting and status='submitted'),
   'aguardando',(select count(*) from searchable where item_type='application' and status='submitted'),
   'em-analise',(select count(*) from searchable where item_type='application' and status='in_review'),
   'informacao',(select count(*) from searchable where item_type='application' and status='needs_information')),
  'items',coalesce((select jsonb_agg(to_jsonb(p)-'cpf'-'rn' order by rn) from page p),'[]'::jsonb)) into v;
 return v;
end$$;
-- end function: public.operator_analysis_queue
