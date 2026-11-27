alter table private.product_events
  drop constraint product_events_event_check,
  drop constraint product_events_panel_check,
  drop constraint product_events_actor_role_check,
  drop constraint product_events_properties_check,
  add constraint product_events_shape_check check (coalesce(case
    when event in ('import.started','import.completed','import.with_errors') then
      panel='loja' and actor_role in ('store_admin','store_staff')
      and properties->>'kind' in ('customers','products') and properties->>'origin' in ('spreadsheet','json','api','nfe','connector')
      and properties=jsonb_build_object('kind',properties->>'kind','origin',properties->>'origin')
    when event in ('application.started','application.submitted','sale.completed') then
      panel='loja' and actor_role in ('store_admin','store_staff') and properties='{}'::jsonb
    when event='analysis.queued' then
      panel='operador' and actor_role in ('store_admin','store_staff') and properties='{}'::jsonb
    when event='analysis.opened' then
      panel='operador' and actor_role='operator' and properties='{}'::jsonb
    when event='analysis.decided' then
      panel='operador' and actor_role in ('operator','system')
      and properties->>'outcome' in ('approved','rejected','needs_information')
      and properties-array['outcome','duration_minutes']='{}'::jsonb
    when event='contract.link_sent' then
      panel='loja' and actor_role='system' and properties='{}'::jsonb
    when event='contract.accepted' then
      ((panel='cliente' and actor_role in ('customer','system')) or (panel='loja' and actor_role in ('store_admin','store_staff')))
      and (not (properties ? 'channel') or properties->>'channel' in ('portal_link','customer_session','counter_verified'))
      and properties-array['channel','duration_minutes']='{}'::jsonb
    else false end, false) and (not (properties ? 'duration_minutes') or
      (jsonb_typeof(properties->'duration_minutes')='number' and properties->>'duration_minutes' ~ '^(0|[1-9][0-9]*)$'
        and properties->'duration_minutes' between '0'::jsonb and '43200'::jsonb)));

-- Operators, the signed portal and worker sessions have no active store header for the subject of the event.
-- Check the same rollout using the actual unit of the canonical database row.
create function private.credit_product_metrics_enabled(p_store uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.feature_flags f join public.stores s on s.id=p_store and s.active
    where f.key='metricas_de_uso' and (f.state='on' or (f.state='pilot' and exists(
      select 1 from public.feature_flag_stores u where u.flag_key=f.key and u.store_id=s.id))));
$$;

create function private.product_event_store_role(p_store uuid)
returns text language sql stable security definer set search_path='' as $$
  select u.role::text from private.active_unit() u where u.store_id=p_store and u.role in ('store_admin','store_staff');
$$;

create function private.product_event_duration(p_started timestamptz,p_finished timestamptz)
returns integer language sql immutable strict set search_path='' as $$
  select case when not isfinite(p_started) or not isfinite(p_finished) then null
    when extract(epoch from p_finished-p_started) between 0 and 2592000
    then floor(extract(epoch from p_finished-p_started)/60)::integer end;
$$;

create function private.insert_credit_product_event(p_event text,p_panel text,p_store uuid,p_actor text,p_properties jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path='' as $$
begin
  insert into private.product_events(event,panel,store_id,actor_role,properties) values(p_event,p_panel,p_store,p_actor,p_properties);
exception when check_violation then
  -- A missing partition or incompatible metric cannot prevent the underlying action.
  return;
end;
$$;

create function private.record_application_product_events()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_role text;
begin
  if not private.credit_product_metrics_enabled(new.store_id) then return null; end if;
  if tg_op='UPDATE' and new.status='in_review' then
    if (select private.operator_can('credit')) then
      perform private.insert_credit_product_event('analysis.opened','operador',new.store_id,'operator');
    end if;
    return null;
  end if;
  v_role:=private.product_event_store_role(new.store_id);
  if v_role is null then return null; end if;
  if tg_op='INSERT' then
    perform private.insert_credit_product_event('application.started','loja',new.store_id,v_role);
  elsif new.submitted_at is not null then
    if old.status='draft' then perform private.insert_credit_product_event('application.submitted','loja',new.store_id,v_role); end if;
    perform private.insert_credit_product_event('analysis.queued','operador',new.store_id,v_role);
  end if;
  return null;
end;
$$;

create trigger applications_product_draft after insert on public.applications
  for each row when (new.status='draft') execute function private.record_application_product_events();
create trigger applications_product_queue after update of status on public.applications
  for each row when ((old.status in ('draft','needs_information') and new.status='submitted')
    or (old.status='submitted' and new.status='in_review')) execute function private.record_application_product_events();

create function private.record_decision_product_event()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_submitted timestamptz;
begin
  if not private.credit_product_metrics_enabled(new.store_id) then return null; end if;
  select a.submitted_at into v_submitted from public.applications a where a.id=new.application_id and a.store_id=new.store_id
    and a.status in ('submitted','in_review');
  if not found then return null; end if;
  perform private.insert_credit_product_event('analysis.decided','operador',new.store_id,
    case when new.operator_id is null then 'system' else 'operator' end,
    jsonb_strip_nulls(jsonb_build_object('outcome',new.action,'duration_minutes',private.product_event_duration(v_submitted,new.created_at))));
  return null;
end;
$$;

create trigger decisions_product_event after insert on public.application_decisions
  for each row execute function private.record_decision_product_event();

create function private.record_sale_product_event()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_role text;
begin
  if not private.credit_product_metrics_enabled(new.store_id) then return null; end if;
  v_role:=private.product_event_store_role(new.store_id);
  if v_role is not null then perform private.insert_credit_product_event('sale.completed','loja',new.store_id,v_role); end if;
  return null;
end;
$$;

create trigger sales_product_event after insert on public.sales
  for each row when (new.status in ('active','paid')) execute function private.record_sale_product_event();

create function private.record_contract_link_product_event()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if private.credit_product_metrics_enabled(new.store_id) then
    perform private.insert_credit_product_event('contract.link_sent','loja',new.store_id,'system');
  end if;
  return null;
end;
$$;

create trigger deliveries_product_link_sent after update of status on public.operational_deliveries
  for each row when (new.kind='welcome' and old.status<>'sent' and new.status='sent' and new.accepted_at is not null)
  execute function private.record_contract_link_product_event();

create function private.record_contract_acceptance_product_event()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_approved timestamptz; v_role text; v_panel text:='cliente';
begin
  if not private.credit_product_metrics_enabled(new.store_id) then return null; end if;
  if new.accepted_channel='counter_verified' then
    v_role:=private.product_event_store_role(new.store_id);
    if v_role is not null then v_panel:='loja'; end if;
  elsif new.accepted_channel in ('portal_link','customer_session') then
    v_role:='customer';
  end if;
  select d.created_at into v_approved from public.sales s
  join public.application_decisions d on d.application_id=s.application_id and d.store_id=s.store_id
  where s.id=new.sale_id and s.store_id=new.store_id and d.action='approved' and d.created_at<=s.created_at
  order by d.created_at desc,d.id limit 1;
  perform private.insert_credit_product_event('contract.accepted',v_panel,new.store_id,coalesce(v_role,'system'),
    jsonb_strip_nulls(jsonb_build_object('channel',new.accepted_channel,'duration_minutes',private.product_event_duration(v_approved,new.accepted_at))));
  return null;
end;
$$;

create trigger contracts_product_acceptance after update of status on public.sale_contracts
  for each row when (old.status='pending' and new.status='accepted' and new.accepted_at is not null)
  execute function private.record_contract_acceptance_product_event();

revoke all on function private.credit_product_metrics_enabled(uuid), private.product_event_store_role(uuid),
  private.product_event_duration(timestamptz,timestamptz), private.insert_credit_product_event(text,text,uuid,text,jsonb),
  private.record_application_product_events(), private.record_decision_product_event(), private.record_sale_product_event(),
  private.record_contract_link_product_event(), private.record_contract_acceptance_product_event()
  from public,anon,authenticated,service_role;
