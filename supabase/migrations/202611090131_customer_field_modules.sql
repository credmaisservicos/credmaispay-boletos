-- Customer proposals never modify agreements, debt or payments. Team ownership is immutable.
create table public.customer_renegotiation_requests (
 request_id uuid primary key references public.customer_requests(id),
 sale_id uuid not null references public.sales(id),
 total_cents bigint not null check(total_cents>0), entry_cents bigint not null check(entry_cents>=0 and entry_cents<total_cents),
 installment_cents bigint[] not null check(cardinality(installment_cents) between 1 and 48), created_at timestamptz not null default now()
);
create index customer_renegotiation_sale_idx on public.customer_renegotiation_requests(sale_id);
alter table public.customer_renegotiation_requests enable row level security;
revoke all on public.customer_renegotiation_requests from anon,authenticated;
grant select on public.customer_renegotiation_requests to authenticated;
create policy customer_renegotiation_operator_read on public.customer_renegotiation_requests for select to authenticated using((select private.is_operator()));

create function public.customer_renegotiation(p_token text,p_sale_id uuid,p_entry bigint,p_count integer,p_capacity bigint,p_submit boolean default false,p_expected_total bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_cpf text:=private.customer_session_cpf(p_token); v_sale public.sales; v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
 v_total bigint; v_left bigint; v_count integer; v_values bigint[]; v_request text; v_existing uuid; v_message text;
begin
 if v_cpf is null then return jsonb_build_object('error','invalid_session'); end if;
 select s.* into v_sale from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id
 where s.id=p_sale_id and c.cpf=v_cpf and s.status='active' for update of s;
 if not found then return jsonb_build_object('error','invalid'); end if;
 v_total:=case when v_sale.entry_status='pending' then v_sale.entry_cents else 0 end;
 select v_total+coalesce(sum(i.amount_cents+private.late_charges_cents(i.amount_cents,i.due_on,v_today)),0) into v_total
 from public.installments i where i.sale_id=v_sale.id and i.status not in('paid','cancelled') and i.agreement_id is null;
 select v_total+coalesce(sum(i.amount_cents+private.late_charges_cents(i.amount_cents,i.due_on,v_today)),0) into v_total
 from public.agreement_installments i join public.agreements a on a.id=i.agreement_id
 where a.sale_id=v_sale.id and a.status='active' and i.status='open';
 if p_entry is null or p_count is null or p_capacity is null or v_total<1 or p_entry<0 or p_entry>=v_total or p_count<0 or p_count>48 or p_capacity<0 then return jsonb_build_object('error','invalid'); end if;
 v_left:=v_total-p_entry;
 v_count:=case when p_count>0 then p_count when p_capacity>0 then least(49,ceil(v_left::numeric/p_capacity))::integer else 0 end;
 if v_count<1 or v_count>48 or v_count>v_left then return jsonb_build_object('error','invalid');end if;
 select array_agg(v_left/v_count+case when n<=v_left%v_count then 1 else 0 end order by n) into v_values from generate_series(1,v_count) n;
 if p_capacity>0 and v_values[1]>p_capacity then return jsonb_build_object('error','invalid');end if;
 if p_submit then
  if p_expected_total is distinct from v_total then return jsonb_build_object('error','changed');end if;
  select r.id into v_existing from public.customer_renegotiation_requests q join public.customer_requests r on r.id=q.request_id
   where q.sale_id=v_sale.id and r.cpf=v_cpf and r.status in('open','answered') order by r.created_at desc limit 1;
  if v_existing is not null then return jsonb_build_object('request_id',v_existing,'duplicate',true);end if;
  v_message:=format('Proposta de renegociação para análise humana. Dívida consultada: %s centavos. Entrada: %s centavos. Parcelas mensais em centavos: %s. Total sem desconto: %s centavos. Simulação sem aceite e sem alteração da dívida.',v_total,p_entry,array_to_string(v_values,', '),v_total);
  v_request:=public.customer_create_request(p_token,'renegociacao',v_sale.id,v_message);
  if v_request !~ '^[0-9a-f-]{36}$' then return jsonb_build_object('error',v_request);end if;
  insert into public.customer_renegotiation_requests(request_id,sale_id,total_cents,entry_cents,installment_cents) values(v_request::uuid,v_sale.id,v_total,p_entry,v_values);
  return jsonb_build_object('request_id',v_request);
 end if;
 return jsonb_build_object('total_cents',v_total,'entry_cents',p_entry,'installments',v_values,'as_of',v_today);
end $$;
revoke all on function public.customer_renegotiation(text,uuid,bigint,integer,bigint,boolean,bigint) from public;
grant execute on function public.customer_renegotiation(text,uuid,bigint,integer,bigint,boolean,bigint) to anon,authenticated;

create table public.field_opportunities (
 id uuid primary key default gen_random_uuid(), team_id uuid not null references public.field_agents(user_id), owner_id uuid not null references public.field_agents(user_id),
 full_name text not null check(length(trim(full_name)) between 3 and 120), phone text not null check(phone ~ '^[0-9]{10,11}$'),
 store_slug text not null check(length(store_slug) between 2 and 80), interest text not null check(length(trim(interest)) between 3 and 200),
 stage text not null default 'new' check(stage in('new','contacted','interested','closed','lost')), return_on date,
 notes text not null default '' check(length(notes)<=2000), pre_application_id uuid unique references public.pre_applications(id), application_id uuid unique references public.applications(id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index field_opportunities_team_idx on public.field_opportunities(team_id,owner_id,return_on);
create table public.field_contact_events (
 id uuid primary key default gen_random_uuid(), opportunity_id uuid not null references public.field_opportunities(id), actor_id uuid not null references auth.users(id),
 kind text not null check(kind in('visit','call','message')), result text not null check(length(trim(result)) between 3 and 500), created_at timestamptz not null default now()
);
create index field_contact_events_opportunity_idx on public.field_contact_events(opportunity_id,created_at desc);
create table public.field_monthly_goals (
 team_id uuid not null references public.field_agents(user_id), seller_id uuid not null references public.field_agents(user_id), month date not null check(extract(day from month)=1 and month between '2020-01-01' and '2099-12-01'),
 visits integer not null check(visits between 0 and 100000), opportunities integer not null check(opportunities between 0 and 100000), conversions integer not null check(conversions between 0 and 100000),
 primary key(team_id,seller_id,month), updated_at timestamptz not null default now()
);
create index field_monthly_goals_seller_idx on public.field_monthly_goals(seller_id,month);
create function private.field_module_access(p_team uuid,p_owner uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.field_agents a where a.user_id=(select private.current_field_agent()) and
 ((a.kind='coordinator' and a.user_id=p_team) or (a.user_id=p_owner and coalesce(a.coordinator_id,a.user_id)=p_team)))
$$;
revoke all on function private.field_module_access(uuid,uuid) from public; grant execute on function private.field_module_access(uuid,uuid) to authenticated;
alter table public.field_opportunities enable row level security;
alter table public.field_contact_events enable row level security;
alter table public.field_monthly_goals enable row level security;
revoke all on public.field_opportunities,public.field_contact_events,public.field_monthly_goals from anon,authenticated;
grant select on public.field_opportunities,public.field_contact_events,public.field_monthly_goals to authenticated;
create policy field_opportunities_read on public.field_opportunities for select to authenticated using(private.field_module_access(team_id,owner_id));
create policy field_contacts_read on public.field_contact_events for select to authenticated using(exists(select 1 from public.field_opportunities o where o.id=opportunity_id and private.field_module_access(o.team_id,o.owner_id)));
create policy field_goals_read on public.field_monthly_goals for select to authenticated using(private.field_module_access(team_id,seller_id));

create function public.field_save_opportunity(p_id uuid,p_owner uuid,p_name text,p_phone text,p_store text,p_interest text,p_stage text,p_return date,p_notes text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_me public.field_agents; v_row public.field_opportunities; v_team uuid; v_id uuid;
begin
 select * into v_me from public.field_agents where user_id=(select private.current_field_agent()) for update;
 if not found then raise exception 'field agent required' using errcode='42501';end if;
 v_team:=coalesce(v_me.coordinator_id,v_me.user_id);
 if p_id is not null then
  select * into v_row from public.field_opportunities where id=p_id for update;
  if not found or not private.field_module_access(v_row.team_id,v_row.owner_id) then raise exception 'opportunity unavailable' using errcode='42501';end if;
  v_team:=v_row.team_id;
 end if;
 if p_owner is null or (v_me.kind<>'coordinator' and p_owner<>v_me.user_id) or not exists(
  select 1 from public.field_agents a join public.user_memberships m on m.user_id=a.user_id and m.role='field_agent' and m.active
  where a.user_id=p_owner and a.active and coalesce(a.coordinator_id,a.user_id)=v_team) then raise exception 'own active team required' using errcode='42501';end if;
 if not exists(select 1 from public.stores where slug=p_store and active) or p_stage is null or p_stage not in('new','contacted','interested','closed','lost')
  or (p_return is not null and p_return not between '2020-01-01' and '2099-12-31') then raise exception 'invalid opportunity' using errcode='22023';end if;
 if v_row.pre_application_id is not null and p_store is distinct from v_row.store_slug then raise exception 'linked form ownership is fixed' using errcode='22023';end if;
 if p_id is null then
  insert into public.field_opportunities(team_id,owner_id,full_name,phone,store_slug,interest,stage,return_on,notes)
  values(v_team,p_owner,trim(p_name),p_phone,p_store,trim(p_interest),p_stage,p_return,coalesce(p_notes,'')) returning id into v_id;
 else
  update public.field_opportunities set owner_id=p_owner,full_name=trim(p_name),phone=p_phone,store_slug=p_store,interest=trim(p_interest),stage=p_stage,return_on=p_return,notes=coalesce(p_notes,''),updated_at=now() where id=p_id returning id into v_id;
 end if;
 return v_id;
end $$;
create function public.field_log_contact(p_id uuid,p_kind text,p_result text,p_return date) returns void language plpgsql security definer set search_path='' as $$
declare v_row public.field_opportunities;
begin
 select * into v_row from public.field_opportunities where id=p_id for update;
 if not found or not private.field_module_access(v_row.team_id,v_row.owner_id) then raise exception 'opportunity unavailable' using errcode='42501';end if;
 if p_return is not null and p_return not between '2020-01-01' and '2099-12-31' then raise exception 'invalid date' using errcode='22023';end if;
 insert into public.field_contact_events(opportunity_id,actor_id,kind,result) values(p_id,(select auth.uid()),p_kind,trim(p_result));
 update public.field_opportunities set return_on=p_return,stage=case when stage='new' then 'contacted' else stage end,updated_at=now() where id=p_id;
end $$;
create function public.field_save_goal(p_seller uuid,p_month date,p_visits integer,p_opportunities integer,p_conversions integer) returns void language plpgsql security definer set search_path='' as $$
declare v_me uuid:=(select private.current_field_agent());
begin
 perform 1 from public.field_agents where user_id=v_me and kind='coordinator' for update;
 if not found or not exists(select 1 from public.field_agents a join public.user_memberships m on m.user_id=a.user_id and m.active and m.role='field_agent' where a.user_id=p_seller and a.active and a.kind='seller' and a.coordinator_id=v_me) then raise exception 'own active seller required' using errcode='42501';end if;
 insert into public.field_monthly_goals(team_id,seller_id,month,visits,opportunities,conversions) values(v_me,p_seller,p_month,p_visits,p_opportunities,p_conversions)
 on conflict(team_id,seller_id,month) do update set visits=excluded.visits,opportunities=excluded.opportunities,conversions=excluded.conversions,updated_at=now();
end $$;

-- Create the native ficha and its opportunity link in the same transaction; retry cannot create a second ficha.
create function public.field_opportunity_submit(p_id uuid,p_cpf text,p_consent boolean,p_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_row public.field_opportunities; v_result jsonb;
begin
 select * into v_row from public.field_opportunities where id=p_id for update;
 if not found or not private.field_module_access(v_row.team_id,v_row.owner_id) or v_row.owner_id is distinct from (select private.current_field_agent()) then raise exception 'opportunity owner required' using errcode='42501';end if;
 if v_row.pre_application_id is not null then return jsonb_build_object('error','already_sent');end if;
 v_result:=public.submit_field_pre_application(v_row.store_slug,jsonb_build_object('full_name',v_row.full_name,'phone',v_row.phone,'product',v_row.interest,'cpf',p_cpf,'consent',p_consent),p_hash);
 if v_result->>'id' is not null then update public.field_opportunities set pre_application_id=(v_result->>'id')::uuid,updated_at=now() where id=p_id;end if;
 return v_result;
end $$;

-- Every application keeps its ficha origin even when the seller moves or the store submits another proposal.
create table public.field_opportunity_applications (
 application_id uuid primary key references public.applications(id),
 opportunity_id uuid not null references public.field_opportunities(id),
 created_at timestamptz not null default now()
);
create index field_opportunity_applications_opportunity_idx on public.field_opportunity_applications(opportunity_id);
alter table public.field_opportunity_applications enable row level security;
revoke all on public.field_opportunity_applications from anon,authenticated;
grant select on public.field_opportunity_applications to authenticated;
create policy field_opportunity_applications_read on public.field_opportunity_applications for select to authenticated using(exists(select 1 from public.field_opportunities o where o.id=opportunity_id and private.field_module_access(o.team_id,o.owner_id)));
-- Persist the exact native attribution at application creation; manual opportunity stages never count as sales.
create function private.field_opportunity_link_application() returns trigger language plpgsql security definer set search_path='' as $$
declare v_pre uuid;
begin
 if new.field_agent_id is null then return new;end if;
 select p.id into v_pre from public.pre_applications p join public.customers c on c.id=new.customer_id
 where p.store_id=new.store_id and p.cpf=c.cpf and p.field_agent_id=new.field_agent_id and p.status<>'discarded' and p.created_at>now()-interval '30 days'
 order by p.created_at desc limit 1;
 insert into public.field_opportunity_applications(application_id,opportunity_id)
 select new.id,o.id from public.field_opportunities o where o.pre_application_id=v_pre;
 update public.field_opportunities o set application_id=new.id,updated_at=now() where o.pre_application_id=v_pre and o.application_id is null;
 return new;
end $$;
revoke all on function private.field_opportunity_link_application() from public;
create trigger field_opportunity_link_application after insert on public.applications for each row execute function private.field_opportunity_link_application();

create function public.field_modules_panel(p_month date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_me public.field_agents; v_end date:= (p_month+interval '1 month')::date; v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
 select * into v_me from public.field_agents where user_id=(select private.current_field_agent());
 if not found then raise exception 'field agent required' using errcode='42501';end if;
 if p_month is null or extract(day from p_month)<>1 or p_month not between '2020-01-01' and '2099-12-01' then raise exception 'invalid month' using errcode='22023';end if;
 return jsonb_build_object('me',jsonb_build_object('id',v_me.user_id,'kind',v_me.kind),'today',v_today,
 'members',coalesce((select jsonb_agg(jsonb_build_object('id',a.user_id,'name',a.full_name) order by a.full_name) from public.field_agents a join public.user_memberships m on m.user_id=a.user_id and m.active and m.role='field_agent'
 where a.active and (a.user_id=v_me.user_id or (v_me.kind='coordinator' and a.coordinator_id=v_me.user_id))),'[]'::jsonb),
 'opportunities',coalesce((select jsonb_agg(to_jsonb(q) order by q.return_on nulls last,q.created_at desc) from (
 select o.*,a.full_name owner_name,(select s.status from public.sales s where s.application_id=o.application_id) sale_status,
 coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'result',e.result,'created_at',e.created_at) order by e.created_at desc) from public.field_contact_events e where e.opportunity_id=o.id),'[]'::jsonb) contacts
 from public.field_opportunities o join public.field_agents a on a.user_id=o.owner_id where private.field_module_access(o.team_id,o.owner_id) order by o.return_on nulls last,o.created_at desc limit 200) q),'[]'::jsonb),
 'goals',coalesce((select jsonb_agg(jsonb_build_object('seller_id',a.user_id,'name',a.full_name,'visits',coalesce(g.visits,0),'opportunities',coalesce(g.opportunities,0),'conversions',coalesce(g.conversions,0),
 'actual_visits',(select count(*) from public.field_contact_events e join public.field_opportunities o on o.id=e.opportunity_id where o.team_id=coalesce(a.coordinator_id,a.user_id) and o.owner_id=a.user_id and e.actor_id=a.user_id and e.kind='visit' and (e.created_at at time zone 'America/Sao_Paulo')::date>=p_month and (e.created_at at time zone 'America/Sao_Paulo')::date<v_end),
 'actual_opportunities',(select count(*) from public.field_opportunities o where o.team_id=coalesce(a.coordinator_id,a.user_id) and o.owner_id=a.user_id and (o.created_at at time zone 'America/Sao_Paulo')::date>=p_month and (o.created_at at time zone 'America/Sao_Paulo')::date<v_end),
 'actual_conversions',(select count(*) from public.field_opportunities o join public.sales s on s.application_id=o.application_id where o.team_id=coalesce(a.coordinator_id,a.user_id) and o.owner_id=a.user_id and s.status<>'cancelled' and (s.created_at at time zone 'America/Sao_Paulo')::date>=p_month and (s.created_at at time zone 'America/Sao_Paulo')::date<v_end),
 'overdue',(select count(*) from public.field_opportunities o where o.team_id=coalesce(a.coordinator_id,a.user_id) and o.owner_id=a.user_id and o.return_on<v_today and o.stage not in('closed','lost'))
 ) order by a.full_name) from public.field_agents a left join public.field_monthly_goals g on g.team_id=coalesce(a.coordinator_id,a.user_id) and g.seller_id=a.user_id and g.month=p_month
 where a.active and (a.user_id=v_me.user_id or (v_me.kind='coordinator' and a.coordinator_id=v_me.user_id))),'[]'::jsonb));
end $$;
revoke all on function public.field_save_opportunity(uuid,uuid,text,text,text,text,text,date,text),public.field_log_contact(uuid,text,text,date),public.field_save_goal(uuid,date,integer,integer,integer),public.field_opportunity_submit(uuid,text,boolean,text),public.field_modules_panel(date) from public,anon;
grant execute on function public.field_save_opportunity(uuid,uuid,text,text,text,text,text,date,text),public.field_log_contact(uuid,text,text,date),public.field_save_goal(uuid,date,integer,integer,integer),public.field_opportunity_submit(uuid,text,boolean,text),public.field_modules_panel(date) to authenticated;

-- Preserve native history rules except rows explicitly linked to the new immutable commercial team.
create function private.field_native_module_access(p_pre uuid,p_application uuid,p_agent uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case when exists(select 1 from public.field_opportunities o where (p_pre is not null and o.pre_application_id=p_pre) or (p_application is not null and exists(select 1 from public.field_opportunity_applications l where l.application_id=p_application and l.opportunity_id=o.id)))
 then exists(select 1 from public.field_opportunities o where ((p_pre is not null and o.pre_application_id=p_pre) or (p_application is not null and exists(select 1 from public.field_opportunity_applications l where l.application_id=p_application and l.opportunity_id=o.id))) and private.field_module_access(o.team_id,o.owner_id))
 else private.field_can_see(p_agent) end
$$;
revoke all on function private.field_native_module_access(uuid,uuid,uuid) from public;
grant execute on function private.field_native_module_access(uuid,uuid,uuid) to authenticated;
create or replace function public.field_panel()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_me public.field_agents;
  v_team uuid[];
  v_month timestamptz := date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select * into v_me from public.field_agents where user_id = (select private.current_field_agent());
  if not found then raise exception 'field agent required' using errcode = '42501'; end if;
  v_team := array(select v_me.user_id union select user_id from public.field_agents where coordinator_id = v_me.user_id);
  return jsonb_build_object(
    'me', jsonb_build_object('name', v_me.full_name, 'kind', v_me.kind, 'rate_bps', v_me.commission_rate_bps, 'override_bps', v_me.override_rate_bps, 'seller_rate_bps', v_me.seller_rate_bps),
    'team', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.user_id, 'name', a.full_name, 'phone', a.phone, 'active', a.active, 'rate_bps', a.commission_rate_bps,
        'forms_month', (select count(*) from public.pre_applications p where p.field_agent_id = a.user_id and p.created_at >= v_month and private.field_native_module_access(p.id,null,p.field_agent_id)),
        'sales_month', (select count(*) from public.sales s join public.applications ap on ap.id = s.application_id where ap.field_agent_id = a.user_id and s.created_at >= v_month and s.status <> 'cancelled' and private.field_native_module_access(null,ap.id,ap.field_agent_id)),
        'sales_month_cents', (select coalesce(sum(s.sale_amount_cents), 0) from public.sales s join public.applications ap on ap.id = s.application_id where ap.field_agent_id = a.user_id and s.created_at >= v_month and s.status <> 'cancelled' and private.field_native_module_access(null,ap.id,ap.field_agent_id))
      ) order by a.full_name) from public.field_agents a where a.coordinator_id = v_me.user_id), '[]'::jsonb),
    'forms', coalesce((select jsonb_agg(f order by f ->> 'created_at' desc) from (
      select jsonb_build_object(
        'id', p.id, 'created_at', p.created_at, 'name', p.full_name, 'store', st.name, 'agent', a.full_name,
        'amount_cents', p.amount_cents, 'pre_status', p.status,
        'application_status', ap.status, 'sale_cents', sa.sale_amount_cents, 'sale_status', sa.status) as f
      from public.pre_applications p
      join public.stores st on st.id = p.store_id
      join public.field_agents a on a.user_id = p.field_agent_id
      left join lateral (
        select x.id, x.status from public.applications x join public.customers c on c.id = x.customer_id
        where x.field_agent_id = p.field_agent_id and x.store_id = p.store_id and c.cpf = p.cpf and x.created_at >= p.created_at and private.field_native_module_access(null,x.id,x.field_agent_id)
        order by x.created_at limit 1) ap on true
      left join public.sales sa on sa.application_id = ap.id
      where private.field_native_module_access(p.id,null,p.field_agent_id)
      order by p.created_at desc limit 100) q), '[]'::jsonb),
    'commission', jsonb_build_object(
      'pending_cents', (select coalesce(sum(amount_cents), 0) from public.field_commissions where agent_id = v_me.user_id and status = 'pending'),
      'month_cents', (select coalesce(sum(amount_cents), 0) from public.field_commissions where agent_id = v_me.user_id and status <> 'cancelled' and created_at >= v_month),
      'paid_cents', (select coalesce(sum(amount_cents), 0) from public.field_commissions where agent_id = v_me.user_id and status = 'paid')),
    'late', coalesce((select jsonb_agg(l order by (l ->> 'days')::int desc) from (
      select jsonb_build_object('customer', c.full_name, 'phone', c.phone, 'store', st.name, 'agent', a.full_name,
        'days', v_today - min(i.due_on), 'count', count(*), 'amount_cents', sum(i.amount_cents)) as l
      from public.installments i
      join public.sales s on s.id = i.sale_id and s.status = 'active'
      join public.applications ap on ap.id = s.application_id and private.field_native_module_access(null,ap.id,ap.field_agent_id)
      join public.customers c on c.id = ap.customer_id
      join public.stores st on st.id = s.store_id
      join public.field_agents a on a.user_id = ap.field_agent_id
      where i.status in ('issued', 'sent', 'overdue') and i.due_on < v_today
      group by c.id, c.full_name, c.phone, st.name, a.full_name
      limit 200) q), '[]'::jsonb)
  );
end; $$;
