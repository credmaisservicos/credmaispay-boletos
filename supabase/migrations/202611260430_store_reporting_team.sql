create function private.store_reporting_team(p_store uuid)
returns table (user_id uuid, name text, email text, role text, active boolean)
language sql stable security definer set search_path='' as $$
  select m.user_id, coalesce(nullif(m.display_name,''),nullif(u.raw_user_meta_data->>'full_name',''),split_part(u.email::text,'@',1),'Pessoa da loja'),
    u.email::text, case when m.store_id=p_store then m.role else b.role end, m.active
  from public.user_memberships m join auth.users u on u.id=m.user_id
  left join public.store_branch_access b on b.user_id=m.user_id and b.store_id=p_store
  where m.role in ('store_admin','store_staff') and (m.store_id=p_store or b.store_id is not null);
$$;
revoke all on function private.store_reporting_team(uuid) from public,anon,authenticated;

create function public.store_reporting_team(p_report text)
returns table (user_id uuid, name text, email text, active boolean)
language plpgsql stable security definer set search_path='' as $$
declare v_store uuid := (select private.current_store_id()); v_all boolean := false;
begin
  if p_report='performance' then
    if v_store is null or not (select private.is_store_admin()) then raise exception 'admin required' using errcode='42501'; end if;
    return query select t.user_id,t.name,t.email,t.active from private.store_reporting_team(v_store) t order by t.name,t.user_id;
  elsif p_report='funnel' then
    v_store:=private.store_module_access('agenda_ler');
    if not (select private.store_can('propostas_ler')) then raise exception 'proposal access required' using errcode='42501'; end if;
    v_all:=(select private.store_can('financeiro')) and (select private.store_sees_all());
    return query select t.user_id,t.name,null::text,t.active from private.store_reporting_team(v_store) t
      where t.active and (v_all or t.user_id=(select auth.uid())) order by t.name,t.user_id;
  else
    raise exception 'unknown report' using errcode='22023';
  end if;
end;
$$;
revoke all on function public.store_reporting_team(text) from public,anon;
grant execute on function public.store_reporting_team(text) to authenticated;

create or replace function public.store_team_performance(p_from date,p_to date)
returns table(user_id uuid,email text,role text,applications bigint,approved bigint,rejected bigint,sales bigint,sales_cents bigint)
language plpgsql stable security definer set search_path='' as $$
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null or not (select private.is_store_admin()) then raise exception 'store admin required' using errcode='42501'; end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_to<p_from then
    raise exception 'invalid reporting period' using errcode='22023';
  end if;
  return query
  with bounds as (
    select p_from::timestamp at time zone 'America/Sao_Paulo' as starts_at,
      (p_to+1)::timestamp at time zone 'America/Sao_Paulo' as ends_at
  ), requests as (
    select a.created_by as author,count(*) as submitted,
      count(*) filter(where a.status in ('approved','sale_completed','expired')) as approved_count,
      count(*) filter(where a.status='rejected') as rejected_count
    from public.applications a cross join bounds b
    where a.store_id=v_store and a.status<>'draft' and a.submitted_at>=b.starts_at and a.submitted_at<b.ends_at
    group by a.created_by
  ), completed as (
    select a.created_by as author,count(*) as sales_count,sum(s.sale_amount_cents)::bigint as amount
    from public.sales s join public.applications a on a.id=s.application_id and a.store_id=s.store_id cross join bounds b
    where s.store_id=v_store and s.status<>'cancelled' and s.created_at>=b.starts_at and s.created_at<b.ends_at
    group by a.created_by
  )
  select t.user_id,t.name,t.role,coalesce(r.submitted,0),coalesce(r.approved_count,0),coalesce(r.rejected_count,0),
    coalesce(c.sales_count,0),coalesce(c.amount,0)
  from private.store_reporting_team(v_store) t
  left join requests r on r.author=t.user_id left join completed c on c.author=t.user_id;
end;
$$;

create function private.store_goal_member_is_active(p_store uuid,p_person uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select p_store=(select private.current_store_id()) and (select private.is_store_admin())
    and exists(select 1 from private.store_reporting_team(p_store) t where t.user_id=p_person and t.active);
$$;
revoke all on function private.store_goal_member_is_active(uuid,uuid) from public,anon;
grant execute on function private.store_goal_member_is_active(uuid,uuid) to authenticated;

alter policy store_goals_insert on public.store_goals with check (
  store_id=(select private.current_store_id()) and (select private.is_store_admin()) and created_by=(select auth.uid())
  and (user_id is null or private.store_goal_member_is_active(store_id,user_id))
);

alter function public.record_data_export(text,text[],integer,boolean,uuid,jsonb) rename to record_previous_data_export;
alter function public.record_previous_data_export(text,text[],integer,boolean,uuid,jsonb) set schema private;
revoke all on function private.record_previous_data_export(text,text[],integer,boolean,uuid,jsonb) from public,anon,authenticated,service_role;

create function public.record_data_export(p_scope text,p_filters text[],p_row_count integer,
  p_full_document boolean default false,p_operator_store uuid default null,p_period jsonb default '{}'::jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_store uuid := (select private.current_store_id()); v_filters text[]; v_period jsonb;
begin
  if p_scope is distinct from 'loja/desempenho' then
    return private.record_previous_data_export(p_scope,p_filters,p_row_count,p_full_document,p_operator_store,p_period);
  end if;
  if v_store is null or not (select private.is_store_admin()) or p_full_document is true then
    raise exception 'export access required' using errcode='42501';
  end if;
  if p_row_count is null or p_row_count not between 0 and 5000 or coalesce(cardinality(p_filters),0)>100 then
    raise exception 'invalid export metadata' using errcode='22023';
  end if;
  select coalesce(array_agg(distinct key order by key),'{}') into v_filters from unnest(p_filters) key
    where key in ('periodo','q','ordem');
  select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into v_period
  from jsonb_each_text(case when jsonb_typeof(p_period)='object' then p_period else '{}'::jsonb end)
  where key in ('de','ate') and value ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$';
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,(select auth.uid()),'data.exported',jsonb_build_object('scope',p_scope,'filters',v_filters,'row_count',p_row_count,
    'period',v_period,'full_document',false));
  return true;
end;
$$;
revoke all on function public.record_data_export(text,text[],integer,boolean,uuid,jsonb) from public,anon,service_role;
grant execute on function public.record_data_export(text,text[],integer,boolean,uuid,jsonb) to authenticated;
