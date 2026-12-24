CREATE OR REPLACE FUNCTION public.commercial_funnel(p_from date, p_until date, p_store uuid DEFAULT NULL::uuid, p_seller uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid; v_operator boolean:=coalesce(private.operator_can('finance'),false); v_all boolean; v_result jsonb;
begin
 if p_from is null or p_until is null or not isfinite(p_from) or not isfinite(p_until) or p_until<p_from or p_until-p_from>3660 then raise exception 'invalid reporting period' using errcode='22023'; end if;
 if v_operator then v_store:=p_store; v_all:=true;
 else
  v_store:=private.store_module_access('agenda_ler');
   if not (select private.store_can('propostas_ler')) then raise exception 'proposal access required' using errcode = '42501'; end if;v_all:=private.store_can('financeiro') and private.store_sees_all();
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
