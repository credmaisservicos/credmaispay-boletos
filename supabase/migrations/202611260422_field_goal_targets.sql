alter table public.field_monthly_goals
  add column sales_target_cents bigint check (sales_target_cents between 1 and 99999999999),
  add column max_delinquency_bps integer check (max_delinquency_bps between 0 and 10000);

-- Use the existing coordinator and active-seller checks for both existing and new targets.
create function public.field_save_goal_targets(p_seller uuid,p_month date,p_visits integer,p_opportunities integer,
  p_conversions integer,p_sales_target_cents bigint,p_max_delinquency_bps integer)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform public.field_save_goal(p_seller,p_month,p_visits,p_opportunities,p_conversions);
  update public.field_monthly_goals set sales_target_cents=p_sales_target_cents,max_delinquency_bps=p_max_delinquency_bps
  where team_id=(select private.current_field_agent()) and seller_id=p_seller and month=p_month;
end;
$$;
revoke all on function public.field_save_goal_targets(uuid,date,integer,integer,integer,bigint,integer) from public,anon;
grant execute on function public.field_save_goal_targets(uuid,date,integer,integer,integer,bigint,integer) to authenticated;

alter function public.field_goal_results(date) set schema private;
alter function private.field_goal_results(date) rename to field_goal_activity_results;
revoke all on function private.field_goal_activity_results(date) from public,anon,authenticated,service_role;

create function public.field_goal_results(p_month date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_result jsonb := private.field_goal_activity_results(p_month);
  v_team uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_end date := (p_month+interval '1 month')::date;
  v_rows jsonb;
begin
  select coalesce(a.coordinator_id,a.user_id) into v_team from public.field_agents a where a.user_id=(v_result#>>'{me,id}')::uuid;
  with people as materialized (
    select (item->>'seller_id')::uuid seller_id,item,ordinality
    from jsonb_array_elements(v_result->'items') with ordinality p(item,ordinality)
  ), portfolio as materialized (
    select ap.id application_id,ap.store_id,o.owner_id seller_id
    from people p join public.field_opportunities o on o.owner_id=p.seller_id
    join public.field_opportunity_applications l on l.opportunity_id=o.id
    join public.applications ap on ap.id=l.application_id
    where private.field_module_access(o.team_id,o.owner_id)
    union all
    select ap.id,ap.store_id,ap.field_agent_id
    from people p join public.applications ap on ap.field_agent_id=p.seller_id
    where not exists(select 1 from public.field_opportunity_applications l where l.application_id=ap.id)
      and private.field_native_module_access(null,ap.id,ap.field_agent_id)
  ), sold as materialized (
    select s.id,s.store_id,s.created_at,s.sale_amount_cents,p.seller_id
    from portfolio p join public.sales s on s.application_id=p.application_id and s.store_id=p.store_id
    where s.status<>'cancelled'
  ), sales_month as (
    select seller_id,count(*) sales,sum(sale_amount_cents) sales_cents from sold
    where created_at>=p_month::timestamp at time zone 'America/Sao_Paulo'
      and created_at<v_end::timestamp at time zone 'America/Sao_Paulo'
    group by seller_id
  ), due as (
    select s.seller_id,i.status<>'paid' unpaid from sold s
    join public.installments i on i.sale_id=s.id and i.store_id=s.store_id
    where i.due_on>=p_month and i.due_on<least(v_end,v_today) and i.status<>'cancelled' and i.agreement_id is null
      and private.sale_contract_payment_allowed(s.id)
    union all
    select s.seller_id,i.status='open' from sold s
    join public.agreements a on a.sale_id=s.id and a.store_id=s.store_id and a.status in('active','completed')
    join public.agreement_installments i on i.agreement_id=a.id and i.store_id=a.store_id
    where i.due_on>=p_month and i.due_on<least(v_end,v_today) and i.status<>'cancelled'
      and private.sale_contract_payment_allowed(s.id)
  ), quality as (
    select seller_id,count(*) due_installments,count(*) filter(where unpaid) overdue_installments from due group by seller_id
  )
  select coalesce(jsonb_agg(p.item||jsonb_build_object(
    'sales',coalesce(s.sales,0),'sales_cents',coalesce(s.sales_cents,0),
    'sales_target_cents',g.sales_target_cents,'max_delinquency_bps',g.max_delinquency_bps,
    'due_installments',coalesce(q.due_installments,0),'overdue_installments',coalesce(q.overdue_installments,0),
    'delinquency_bps',round(10000::numeric*q.overdue_installments/nullif(q.due_installments,0))::integer
  ) order by p.ordinality),'[]'::jsonb) into v_rows
  from people p
  left join sales_month s on s.seller_id=p.seller_id
  left join quality q on q.seller_id=p.seller_id
  left join public.field_monthly_goals g on g.team_id=v_team and g.seller_id=p.seller_id and g.month=p_month;
  return jsonb_set(v_result,'{items}',v_rows);
end;
$$;
revoke all on function public.field_goal_results(date) from public,anon;
grant execute on function public.field_goal_results(date) to authenticated;
notify pgrst, 'reload schema';
