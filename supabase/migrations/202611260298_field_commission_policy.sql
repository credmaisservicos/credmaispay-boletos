alter table public.platform_settings
  add column field_commission_trigger text not null default 'entry_paid'
    check (field_commission_trigger in ('accepted','entry_paid','first_installment')),
  add column field_commission_delay_days integer not null default 0 check (field_commission_delay_days in (0,7,15,30)),
  add column field_commission_cancellation text not null default 'review'
    check (field_commission_cancellation in ('review','retain','recovery_due'));

alter table public.field_commissions add column recovery_status text
  check (recovery_status in ('review','retain','recovery_due','recovered'));

create function public.get_field_commission_policy()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  return (select jsonb_build_object('release_event',s.field_commission_trigger,'delay_days',s.field_commission_delay_days,
    'cancellation',s.field_commission_cancellation) from public.platform_settings s where s.singleton);
end;
$$;
revoke all on function public.get_field_commission_policy() from public,anon;
grant execute on function public.get_field_commission_policy() to authenticated;

create function public.set_field_commission_policy(p_event text,p_days integer,p_cancellation text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_old jsonb;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  if coalesce(p_event,'') not in ('accepted','entry_paid','first_installment') or coalesce(p_days,-1) not in (0,7,15,30)
    or coalesce(p_cancellation,'') not in ('review','retain','recovery_due') then
    raise exception 'invalid commission payment policy' using errcode='22023';
  end if;
  select jsonb_build_object('release_event',field_commission_trigger,'delay_days',field_commission_delay_days,
    'cancellation',field_commission_cancellation) into v_old from public.platform_settings where singleton for update;
  update public.platform_settings set field_commission_trigger=p_event,field_commission_delay_days=p_days,
    field_commission_cancellation=p_cancellation where singleton;
  insert into public.security_events(actor_id,event_type,details) values((select auth.uid()),'settings.changed',
    jsonb_build_object('area','field_commission_policy','previous',v_old,
      'new',jsonb_build_object('release_event',p_event,'delay_days',p_days,'cancellation',p_cancellation)));
end;
$$;
revoke all on function public.set_field_commission_policy(text,integer,text) from public,anon;
grant execute on function public.set_field_commission_policy(text,integer,text) to authenticated;

-- A contract is always required. The policy can also wait for a confirmed entry or first receipt.
create function private.field_commission_payable_at(p_sale_id uuid)
returns timestamptz language sql stable set search_path = '' as $$
  select case
    when ps.field_commission_trigger='accepted' or (ps.field_commission_trigger='entry_paid' and s.entry_cents=0)
      then c.accepted_at
    when ps.field_commission_trigger='entry_paid' and s.entry_status='paid' and s.entry_paid_at is not null
      then greatest(c.accepted_at,s.entry_paid_at)
    when ps.field_commission_trigger='first_installment' and i.status='paid'
      and i.paid_at is not null and i.paid_amount_cents>0 and i.paid_method is distinct from 'loss'
      then greatest(c.accepted_at,i.paid_at)
  end + make_interval(days=>ps.field_commission_delay_days)
  from public.sales s join public.sale_contracts c on c.sale_id=s.id and c.status='accepted'
  left join public.installments i on i.sale_id=s.id and i.installment_number=1
  cross join public.platform_settings ps
  where ps.singleton and s.id=p_sale_id and s.status in ('active','paid') and c.accepted_at is not null;
$$;
revoke all on function private.field_commission_payable_at(uuid) from public,anon,authenticated;

drop function public.pay_field_commissions(uuid);
create function public.pay_field_commissions(p_agent_id uuid,p_expected_total_cents bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_row public.field_commissions; v_sale public.sales; v_count integer:=0; v_total bigint:=0;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if coalesce(p_expected_total_cents,0)<=0 then raise exception 'confirmed total required' using errcode='22023'; end if;
  perform 1 from public.platform_settings where singleton for share;
  for v_sale in select s.* from public.sales s where exists(
      select 1 from public.field_commissions c where c.sale_id=s.id and c.agent_id=p_agent_id and c.status='pending'
    ) order by s.id for update of s loop
    if private.field_commission_payable_at(v_sale.id)<=now() then
      for v_row in update public.field_commissions
        set status='paid',paid_method='manual',paid_at=now(),paid_by=(select auth.uid())
        where sale_id=v_sale.id and agent_id=p_agent_id and status='pending' returning *
      loop
        v_count:=v_count+1;
        v_total:=v_total+v_row.amount_cents;
        insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
        values(v_sale.store_id,v_sale.application_id,(select auth.uid()),'field.commission_marked_paid',
          jsonb_build_object('commission_id',v_row.id,'agent_id',v_row.agent_id,'amount_cents',v_row.amount_cents,'paid_method','manual'));
      end loop;
    end if;
  end loop;
  if v_total<>p_expected_total_cents then raise exception 'payable commission total changed' using errcode='22023'; end if;
  return jsonb_build_object('count',v_count,'total_cents',v_total);
end;
$$;
revoke all on function public.pay_field_commissions(uuid,bigint) from public,anon;
grant execute on function public.pay_field_commissions(uuid,bigint) to authenticated;

create or replace function private.sales_cancel_field_commission()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_row public.field_commissions; v_policy text;
begin
  update public.field_commissions set status='cancelled' where sale_id=new.id and status='pending';
  select field_commission_cancellation into v_policy from public.platform_settings where singleton;
  for v_row in update public.field_commissions set recovery_status=coalesce(v_policy,'review')
    where sale_id=new.id and status='paid' and recovery_status is null returning *
  loop
    insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
    values(new.store_id,new.application_id,(select auth.uid()),'field.commission_after_sale_cancellation',
      jsonb_build_object('commission_id',v_row.id,'status',v_row.recovery_status,'amount_cents',v_row.amount_cents));
  end loop;
  return new;
end;
$$;
revoke all on function private.sales_cancel_field_commission() from public,anon,authenticated;

create function public.resolve_field_commission_cancellation(p_id uuid,p_outcome text,p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_sale public.sales; v_commission public.field_commissions;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  if coalesce(p_outcome,'') not in ('review','retain','recovery_due','recovered')
    or length(btrim(coalesce(p_note,''))) not between 3 and 300 then
    raise exception 'invalid commission decision' using errcode='22023';
  end if;
  select s.* into v_sale from public.sales s join public.field_commissions c on c.sale_id=s.id where c.id=p_id for update of s;
  if not found or v_sale.status<>'cancelled' then raise exception 'cancelled sale required' using errcode='22023'; end if;
  select * into v_commission from public.field_commissions where id=p_id and sale_id=v_sale.id and status='paid' for update;
  if not found or v_commission.recovery_status is null then raise exception 'commission unavailable' using errcode='22023'; end if;
  update public.field_commissions set recovery_status=p_outcome where id=v_commission.id;
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_sale.store_id,v_sale.application_id,(select auth.uid()),'field.commission_cancellation_resolved',
    jsonb_build_object('commission_id',v_commission.id,'previous',v_commission.recovery_status,
      'outcome',p_outcome,'amount_cents',v_commission.amount_cents,'note',btrim(p_note)));
end;
$$;
revoke all on function public.resolve_field_commission_cancellation(uuid,text,text) from public,anon;
grant execute on function public.resolve_field_commission_cancellation(uuid,text,text) to authenticated;

create or replace function public.operator_field_summary()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_month timestamptz := date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', a.user_id, 'name', a.full_name, 'kind', a.kind, 'coordinator_id', a.coordinator_id, 'phone', a.phone, 'active', a.active,
      'rate_bps', a.commission_rate_bps, 'override_bps', a.override_rate_bps, 'seller_rate_bps', a.seller_rate_bps,
      'forms_month', (select count(*) from public.pre_applications p where p.field_agent_id = a.user_id and p.created_at >= v_month),
      'sales_month', (select count(*) from public.sales s join public.applications ap on ap.id = s.application_id where ap.field_agent_id = a.user_id and s.created_at >= v_month and s.status <> 'cancelled'),
      'sales_month_cents', (select coalesce(sum(s.sale_amount_cents), 0) from public.sales s join public.applications ap on ap.id = s.application_id where ap.field_agent_id = a.user_id and s.created_at >= v_month and s.status <> 'cancelled'),
      'pending_cents', (select coalesce(sum(amount_cents), 0) from public.field_commissions c where c.agent_id = a.user_id and c.status = 'pending'),
      'payable_cents', pc.payable_cents, 'next_payable_at', pc.next_payable_at,
      'late_customers', (select count(distinct ap.customer_id) from public.installments i join public.sales s on s.id = i.sale_id and s.status = 'active'
        join public.applications ap on ap.id = s.application_id where ap.field_agent_id = a.user_id and i.status in ('issued', 'sent', 'overdue') and i.due_on < v_today)
    ) order by coalesce(a.coordinator_id, a.user_id), a.kind, a.full_name) from public.field_agents a
    cross join lateral (
      select coalesce(sum(c.amount_cents) filter (where d.payable_at<=now()),0) payable_cents,
        min(d.payable_at) filter (where d.payable_at>now()) next_payable_at
      from public.field_commissions c
      cross join lateral (select private.field_commission_payable_at(c.sale_id) payable_at offset 0) d
      where c.agent_id=a.user_id and c.status='pending'
    ) pc), '[]'::jsonb);
end; $$;

create or replace function public.field_commission_statement(p_month date,p_page integer default 1,p_status text default '',p_agent uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_me uuid:=private.current_field_agent();v_start timestamptz;v_end timestamptz;v jsonb;
begin
 if v_me is null then raise exception 'field agent required' using errcode='42501';end if;
 if p_month is null or not isfinite(p_month) or extract(day from p_month)<>1 or p_month not between '2020-01-01' and '2099-12-01'
 or p_page is null or p_page not between 1 and 1000000 or p_status is null or p_status not in('','pending','paid','cancelled') then raise exception 'invalid statement filters' using errcode='22023';end if;
 if p_agent is not null and not private.field_can_see(p_agent) then raise exception 'agent unavailable' using errcode='42501';end if;
 v_start:=p_month::timestamp at time zone 'America/Sao_Paulo';v_end:=(p_month+interval '1 month') at time zone 'America/Sao_Paulo';
 with visible as materialized (
  select c.id,c.sale_id,c.agent_id,a.full_name agent_name,c.kind,c.base_cents,c.rate_bps,c.amount_cents,c.status,c.created_at,c.paid_at,c.recovery_status,
    d.payable_at,coalesce(d.payable_at<=now(),false) payable_now
  from public.field_commissions c join public.field_agents a on a.user_id=c.agent_id
  left join lateral (select private.field_commission_payable_at(c.sale_id) payable_at where c.status='pending' offset 0) d on true
  where private.field_can_see(c.agent_id) and (p_agent is null or c.agent_id=p_agent)
   and c.created_at>=v_start and c.created_at<v_end and (p_status='' or c.status=p_status)
 ), page as(select * from visible order by created_at desc,id desc limit 25 offset (p_page-1)*25)
 select jsonb_build_object('count',(select count(*) from visible),
  'pending_cents',(select coalesce(sum(amount_cents),0) from visible where status='pending'),
  'paid_cents',(select coalesce(sum(amount_cents),0) from visible where status='paid'),
  'recovered_cents',(select coalesce(sum(amount_cents),0) from visible where recovery_status='recovered'),
  'cancelled_cents',(select coalesce(sum(amount_cents),0) from visible where status='cancelled'),
  'items',coalesce((select jsonb_agg(to_jsonb(p) order by created_at desc,id desc) from page p),'[]'::jsonb),
  'agents',(select coalesce(jsonb_agg(jsonb_build_object('id',a.user_id,'name',a.full_name) order by a.full_name,a.user_id),'[]'::jsonb) from public.field_agents a where private.field_can_see(a.user_id))) into v;
 return v;
end$$;

create or replace function public.reverse_manual_commission_mark(p_id uuid, p_paid_at timestamptz, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.field_commissions; v_sale public.sales;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select s.* into v_sale from public.sales s join public.field_commissions c on c.sale_id = s.id where c.id = p_id for update of s;
  select * into v_row from public.field_commissions where id = p_id for update;
  if not found or v_row.status <> 'paid' or v_row.paid_at is distinct from p_paid_at then raise exception 'commission changed or not paid' using errcode = '22023'; end if;
  if v_row.recovery_status is not null then raise exception 'use the commission cancellation review' using errcode='22023'; end if;
  if v_row.paid_method is distinct from 'manual' then raise exception 'only a manual commission mark can be reversed' using errcode = '22023'; end if;
  -- Field commissions have no bank payout integration. This only undoes the operator's local mark.
  update public.field_commissions set status = case when v_sale.status = 'cancelled' then 'cancelled' else 'pending' end,
    paid_at = null, paid_by = null, paid_method = null where id = p_id;
  insert into public.audit_events(store_id, application_id, actor_id, event_type, details)
  values(v_sale.store_id, v_sale.application_id, (select auth.uid()), 'field.commission_mark_reversed',
    jsonb_build_object('commission_id', p_id, 'previous', to_jsonb(v_row), 'restored_status', case when v_sale.status = 'cancelled' then 'cancelled' else 'pending' end, 'reason', trim(p_reason), 'money_returned', false));
end $$;
