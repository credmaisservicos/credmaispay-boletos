alter table public.applications drop constraint applications_status_check;
alter table public.applications add constraint applications_status_check check (status in (
  'draft','submitted','in_review','needs_information','approved','rejected','sale_completed','cancelled','expired'
));

create function public.expire_application_approvals(p_limit integer default 250)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_row record;
  v_valid_until date;
  v_count integer := 0;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  for v_row in
    select a.id,a.store_id,a.protocol
    from public.applications a
    cross join lateral (
      select d.valid_until from public.application_decisions d where d.application_id=a.id and d.action='approved'
      order by d.created_at desc,d.id desc limit 1
    ) approval
    where a.status='approved' and approval.valid_until<v_today
      and not exists(select 1 from public.sales s where s.application_id=a.id)
    order by approval.valid_until,a.id
    limit least(500,greatest(1,coalesce(p_limit,250))) for update of a skip locked
  loop
    select d.valid_until into v_valid_until from public.application_decisions d
    where d.application_id=v_row.id and d.action='approved' order by d.created_at desc,d.id desc limit 1;
    if v_valid_until is null or v_valid_until>=v_today then continue; end if;
    update public.applications set status='expired',updated_at=now(),customer_waiting=false where id=v_row.id;
    perform private.notify_store(v_row.store_id,'approval.expired','/loja/solicitacoes/'||v_row.id,v_row.id,
      jsonb_build_object('protocol',v_row.protocol,'valid_until',v_valid_until));
    insert into public.audit_events(store_id,application_id,event_type,details)
    values(v_row.store_id,v_row.id,'application.expired',jsonb_build_object('valid_until',v_valid_until));
    v_count:=v_count+1;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.expire_application_approvals(integer) from public,anon,authenticated;
grant execute on function public.expire_application_approvals(integer) to service_role;

alter table public.user_notifications drop constraint user_notifications_event_type_check;
alter table public.user_notifications add constraint user_notifications_event_type_check check (event_type = any (array[
  'application.submitted', 'application.approved', 'application.rejected', 'application.needs_information', 'payout.created',
  'payout.failed', 'payment.review', 'agreement.created', 'fee.created', 'sale.cancelled', 'support.message', 'store.payout_changed',
  'document.flagged', 'collection.promise_broken', 'upload.received', 'sale.completed', 'contract.accepted', 'customer.request',
  'pre_application.received', 'application.message', 'sale.cancellation_requested', 'sale.cancellation_decided', 'announcement.new',
  'task.due', 'material.new', 'approval.expiring', 'approval.expired', 'agreement.proposal_accepted', 'application.transferred', 'board.post',
  'customer.rating', 'lgpd.request', 'lgpd.due', 'sensitive.action', 'customer.unrecognized', 'payout.completed', 'credit.low_balance',
  'fee.block_warning', 'agreement.offer_requested', 'store.signup_submitted', 'preapproval.expiring']));

create or replace function private.document_retention_candidates()
returns table(kind text,target_id uuid,cpf text,store_id uuid,application_id uuid,bucket text,object_path text,label text,eligible_at timestamptz)
language sql stable security definer set search_path='' as $$
  with policy as(select p.*,s.lgpd_retention_years from public.document_retention_policy p cross join public.platform_settings s where p.singleton and s.singleton),
  candidates as(
    select 'attachment'::text kind,t.id target_id,t.cpf,r.store_id,null::uuid application_id,'customer-attachments'::text bucket,t.object_path,
      'Anexo do atendimento '||left(r.id::text,8) label,
      greatest(r.retention_last_activity_at,t.created_at,private.retention_last_activity(t.cpf))+make_interval(days=>p.attachment_days) eligible_at
    from public.customer_request_attachments t join public.customer_requests r on r.id=t.request_id cross join policy p
    where t.storage_removed_at is null and r.status in('closed','cancelled') and p.attachment_days is not null
    union all
    select 'document',d.id,c.cpf,d.store_id,a.id,'application-documents',d.object_path,a.protocol||' · '||d.file_name,
      greatest(private.retention_last_activity(c.cpf),a.updated_at,d.created_at,
        (select max(x.created_at) from public.application_decisions x where x.application_id=a.id),
        case when a.status in('approved','expired') then (select (x.valid_until + 1)::timestamp at time zone 'America/Sao_Paulo' from public.application_decisions x where x.application_id=a.id and x.action='approved' order by x.created_at desc,x.id desc limit 1) end)
      + greatest(make_interval(days=>case when s.id is not null then p.document_days when a.status in('approved','expired') then p.expired_approval_days else p.rejected_days end),
        case when s.id is not null then make_interval(years=>p.lgpd_retention_years) else interval '0 days' end)
    from public.application_documents d join public.applications a on a.id=d.application_id join public.customers c on c.id=a.customer_id
      left join public.sales s on s.application_id=a.id cross join policy p
    where d.storage_removed_at is null and (
      (s.id is not null and s.status in('paid','cancelled') and s.retention_closed_at is not null and p.document_days is not null)
      or (s.id is null and a.status in('rejected','cancelled') and p.rejected_days is not null)
      or (s.id is null and a.status in('approved','expired') and p.expired_approval_days is not null and
        (select x.valid_until from public.application_decisions x where x.application_id=a.id and x.action='approved'
          order by x.created_at desc,x.id desc limit 1)<(now() at time zone 'America/Sao_Paulo')::date)))
  select x.* from candidates x where x.eligible_at<=now() and not private.retention_customer_protected(x.cpf)
$$;

create or replace function public.manage_application_record(p_id uuid, p_action text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v public.applications; v_id uuid := p_id;
begin
  select * into v from public.applications where id = p_id and private.crm_can_application(id) for update;
  if not found or not private.crm_can_manage(v.store_id) then raise exception 'application access denied' using errcode = '42501'; end if;
  if p_action in ('archive','restore') then
    if v.status not in ('rejected','cancelled','sale_completed','expired') then raise exception 'only closed applications can be archived' using errcode = '55000'; end if;
    update public.applications set archived_at = case when p_action = 'archive' then coalesce(archived_at,now()) else null end where id = p_id;
  elsif p_action in ('discard','recover') then
    if (select private.current_store_id()) is distinct from v.store_id or not (select private.store_can('propostas_complementar')) then raise exception 'store selling access required' using errcode = '42501'; end if;
    if v.status <> 'draft' or v.submitted_at is not null or exists (select 1 from public.application_decisions where application_id = p_id)
      or exists (select 1 from public.application_documents where application_id = p_id) or exists (select 1 from public.sales where application_id = p_id) then
      raise exception 'draft has submitted history' using errcode = '55000'; end if;
    if p_action = 'discard' and v.discarded_at is not null then return p_id; end if;
    update public.applications set discarded_at = case when p_action = 'discard' then now() else null end where id = p_id;
  elsif p_action = 'duplicate' then
    if (select private.current_store_id()) is distinct from v.store_id or not (select private.store_can('propostas_complementar')) then raise exception 'store selling access required' using errcode = '42501'; end if;
    perform 1 from public.customers where id = v.customer_id and archived_at is null and private.crm_can_customer(id) for key share;
    if not found then raise exception 'restore customer first' using errcode = '55000'; end if;
    insert into public.applications (store_id, customer_id, request_key, proposed_sale_amount_cents, proposed_entry_cents,
      proposed_installment_count, proposed_installment_cents, proposed_payment_frequency, proposed_first_due_on, sale_description, created_by, consent_at, customer_waiting, buyer_company)
    values (v.store_id, v.customer_id, gen_random_uuid(), v.proposed_sale_amount_cents, v.proposed_entry_cents, v.proposed_installment_count,
      v.proposed_installment_cents, v.proposed_payment_frequency, greatest(v.proposed_first_due_on,(now() at time zone 'America/Sao_Paulo')::date),
      v.sale_description, (select auth.uid()), null, false, v.buyer_company) returning id into v_id;
  else raise exception 'invalid action' using errcode = '22023'; end if;
  insert into public.audit_events(store_id, actor_id, application_id, event_type, details)
    values (v.store_id, (select auth.uid()), p_id, 'application.' || p_action, jsonb_build_object('new_application_id',v_id));
  return v_id;
end; $$;

-- Historical approval metrics include approvals that later expired.
create or replace function public.operator_dashboard(p_since date)
 RETURNS TABLE(store_id uuid, store_name text, store_active boolean, applications bigint, approved bigint, rejected bigint, cancelled bigint, avg_review_minutes numeric, sales bigint, sold_cents bigint, received_cents bigint, credmais_share_cents bigint, open_cents bigint, overdue_cents bigint, payout_pending_cents bigint, payout_completed_cents bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_since timestamptz := (coalesce(p_since, v_today - 30)::timestamp) at time zone 'America/Sao_Paulo';
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with apps as (
    select a.store_id,
      count(*) as applications,
      count(*) filter (where a.status in ('approved', 'sale_completed', 'expired')) as approved,
      count(*) filter (where a.status = 'rejected') as rejected,
      count(*) filter (where a.status = 'cancelled') as cancelled,
      avg(extract(epoch from (d.first_decision - a.submitted_at)) / 60) filter (where d.first_decision >= a.submitted_at) as avg_review_minutes
    from public.applications a
    left join lateral (
      select min(x.created_at) as first_decision from public.application_decisions x where x.application_id = a.id
    ) d on true
    where coalesce(a.submitted_at, a.created_at) >= v_since and a.status <> 'draft'
    group by a.store_id
  ), sold as (
    select s.store_id, count(*) as sales, sum(s.sale_amount_cents) as sold_cents
    from public.sales s where s.created_at >= v_since group by s.store_id
  ), received as (
    select i.store_id, sum(i.amount_cents) as installment_cents, sum(i.amount_cents - coalesce(p.amount_cents, 0)) as share_cents
    from public.installments i
    left join public.store_payouts p on p.installment_id = i.id and p.status <> 'cancelled'
    where i.status = 'paid' and i.paid_at >= v_since
    group by i.store_id
  ), entries as (
    select s.store_id, sum(s.entry_cents) as entry_cents, sum(s.entry_cents - coalesce(p.amount_cents, 0)) as share_cents
    from public.sales s
    left join public.store_payouts p on p.sale_id = s.id and p.source = 'entry' and p.status <> 'cancelled'
    where s.entry_status = 'paid' and s.entry_paid_at >= v_since
    group by s.store_id
  ), advances as (
    select p.store_id, sum(p.amount_cents) as advance_cents
    from public.store_payouts p
    where p.source = 'advance' and p.status = 'completed' and p.completed_at >= v_since
    group by p.store_id
  ), balances as (
    select i.store_id,
      sum(i.amount_cents) filter (where i.status not in ('paid', 'cancelled')) as open_cents,
      sum(i.amount_cents) filter (where i.status not in ('paid', 'cancelled') and i.due_on < v_today) as overdue_cents
    from public.installments i group by i.store_id
  ), payouts as (
    select p.store_id,
      sum(p.amount_cents) filter (where p.status in ('awaiting_approval', 'pending', 'processing', 'failed')) as pending_cents,
      sum(p.amount_cents) filter (where p.status = 'completed' and p.completed_at >= v_since) as completed_cents
    from public.store_payouts p group by p.store_id
  )
  select st.id, st.name, st.active,
    coalesce(apps.applications, 0), coalesce(apps.approved, 0), coalesce(apps.rejected, 0), coalesce(apps.cancelled, 0),
    round(apps.avg_review_minutes, 1),
    coalesce(sold.sales, 0), coalesce(sold.sold_cents, 0)::bigint,
    (coalesce(received.installment_cents, 0) + coalesce(entries.entry_cents, 0))::bigint,
    (coalesce(received.share_cents, 0) + coalesce(entries.share_cents, 0) - coalesce(advances.advance_cents, 0))::bigint,
    coalesce(balances.open_cents, 0)::bigint, coalesce(balances.overdue_cents, 0)::bigint,
    coalesce(payouts.pending_cents, 0)::bigint, coalesce(payouts.completed_cents, 0)::bigint
  from public.stores st
  left join apps on apps.store_id = st.id
  left join sold on sold.store_id = st.id
  left join received on received.store_id = st.id
  left join entries on entries.store_id = st.id
  left join advances on advances.store_id = st.id
  left join balances on balances.store_id = st.id
  left join payouts on payouts.store_id = st.id
  order by st.name;
end;
$function$;

create or replace function public.store_team_performance(p_from date, p_to date)
 returns table(user_id uuid, email text, role text, applications bigint, approved bigint, rejected bigint, sales bigint, sales_cents bigint)
 language plpgsql stable security definer set search_path to ''
as $function$
#variable_conflict use_column
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null or not (select private.is_store_admin()) then raise exception 'store admin required' using errcode = '42501'; end if;
  return query
  with apps as (
    select a.* from public.applications a
    where a.store_id = v_store and a.status <> 'draft'
      and (a.submitted_at at time zone 'America/Sao_Paulo')::date between p_from and p_to
  )
  select m.user_id, coalesce(m.display_name, u.email::text), m.role,
    (select count(*) from apps a where a.created_by = m.user_id),
    (select count(*) from apps a where a.created_by = m.user_id and a.status in ('approved', 'sale_completed', 'expired')),
    (select count(*) from apps a where a.created_by = m.user_id and a.status = 'rejected'),
    (select count(*) from public.sales s join public.applications a on a.id = s.application_id
      where s.store_id = v_store and a.created_by = m.user_id and s.status <> 'cancelled'
        and (s.created_at at time zone 'America/Sao_Paulo')::date between p_from and p_to),
    coalesce((select sum(s.sale_amount_cents) from public.sales s join public.applications a on a.id = s.application_id
      where s.store_id = v_store and a.created_by = m.user_id and s.status <> 'cancelled'
        and (s.created_at at time zone 'America/Sao_Paulo')::date between p_from and p_to), 0)::bigint
  from public.user_memberships m join auth.users u on u.id = m.user_id
  where m.store_id = v_store and m.role in ('store_admin', 'store_staff');
end; $function$;

create or replace function public.store_portfolio_health(p_days integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_days integer := least(greatest(coalesce(p_days, 30), 7), 365);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_open bigint; v_overdue bigint; v_late_customers bigint;
begin
  if not (select private.is_operator()) and not (select private.store_can('financeiro_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  select coalesce(sum(i.amount_cents), 0), coalesce(sum(i.amount_cents) filter (where i.due_on < v_today), 0),
    count(distinct a.customer_id) filter (where i.due_on < v_today)
  into v_open, v_overdue, v_late_customers
  from public.installments i join public.sales s on s.id = i.sale_id join public.applications a on a.id = s.application_id
  where i.store_id = v_store and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null;

  return jsonb_build_object('days', v_days, 'open_cents', v_open, 'overdue_cents', v_overdue, 'late_customers', v_late_customers,
    'periods', (select jsonb_agg(p order by p ->> 'offset') from (
      select jsonb_build_object(
        'offset', k,
        'submitted', count(*) filter (where a.submitted_at is not null),
        'approved', count(*) filter (where a.status in ('approved', 'sale_completed', 'expired')),
        'rejected', count(*) filter (where a.status = 'rejected'),
        'sales', (select count(*) from public.sales s where s.store_id = v_store and s.status <> 'cancelled'
          and s.created_at >= now() - make_interval(days => v_days * (k + 1)) and s.created_at < now() - make_interval(days => v_days * k)),
        'sales_cents', (select coalesce(sum(s.sale_amount_cents), 0) from public.sales s where s.store_id = v_store and s.status <> 'cancelled'
          and s.created_at >= now() - make_interval(days => v_days * (k + 1)) and s.created_at < now() - make_interval(days => v_days * k)),
        'avg_minutes', (select round(avg(extract(epoch from (d.first_at - a2.submitted_at)) / 60)) from public.applications a2
          cross join lateral (select min(dd.created_at) as first_at from public.application_decisions dd where dd.application_id = a2.id) d
          where a2.store_id = v_store and d.first_at >= a2.submitted_at
            and a2.submitted_at >= now() - make_interval(days => v_days * (k + 1)) and a2.submitted_at < now() - make_interval(days => v_days * k))
      ) as p
      from generate_series(0, 1) as k
      left join public.applications a on a.store_id = v_store
        and a.submitted_at >= now() - make_interval(days => v_days * (k + 1)) and a.submitted_at < now() - make_interval(days => v_days * k)
      group by k
    ) q));
end; $$;

create or replace function public.stores_health(p_days integer)
returns table (store_id uuid, name text, segment text, sales_now bigint, sales_cents_now bigint, sales_before bigint, sales_cents_before bigint,
  approved bigint, rejected bigint, open_cents bigint, overdue_cents bigint, overdue_before_ratio numeric)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_days integer := least(greatest(coalesce(p_days, 30), 7), 365);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select s.id, s.name, s.segment,
    (select count(*) from public.sales x where x.store_id = s.id and x.status <> 'cancelled' and x.created_at >= now() - make_interval(days => v_days)),
    (select coalesce(sum(x.sale_amount_cents), 0) from public.sales x where x.store_id = s.id and x.status <> 'cancelled' and x.created_at >= now() - make_interval(days => v_days))::bigint,
    (select count(*) from public.sales x where x.store_id = s.id and x.status <> 'cancelled' and x.created_at >= now() - make_interval(days => 2 * v_days) and x.created_at < now() - make_interval(days => v_days)),
    (select coalesce(sum(x.sale_amount_cents), 0) from public.sales x where x.store_id = s.id and x.status <> 'cancelled' and x.created_at >= now() - make_interval(days => 2 * v_days) and x.created_at < now() - make_interval(days => v_days))::bigint,
    (select count(*) from public.applications a where a.store_id = s.id and a.status in ('approved', 'sale_completed', 'expired') and a.submitted_at >= now() - make_interval(days => v_days)),
    (select count(*) from public.applications a where a.store_id = s.id and a.status = 'rejected' and a.submitted_at >= now() - make_interval(days => v_days)),
    (select coalesce(sum(i.amount_cents), 0) from public.installments i join public.sales x on x.id = i.sale_id
      where x.store_id = s.id and x.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null)::bigint,
    (select coalesce(sum(i.amount_cents), 0) from public.installments i join public.sales x on x.id = i.sale_id
      where x.store_id = s.id and x.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null and i.due_on < v_today)::bigint,
    -- Overdue ratio as it was v_days ago: open then = not paid yet at that time; overdue then = also due before that day.
    (select case when coalesce(sum(i.amount_cents), 0) = 0 then null
      else round(coalesce(sum(i.amount_cents) filter (where i.due_on < v_today - v_days), 0)::numeric / sum(i.amount_cents), 4) end
     from public.installments i join public.sales x on x.id = i.sale_id
     where x.store_id = s.id and x.status <> 'cancelled' and x.created_at < now() - make_interval(days => v_days) and i.agreement_id is null
       and i.status <> 'cancelled' and (i.status <> 'paid' or i.paid_at > now() - make_interval(days => v_days)))
  from public.stores s where s.active and s.slug not like 'loja-teste-qa-%'
  order by 11 desc, 5 desc;
end; $$;

create or replace function public.operator_insights(p_days integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_days integer := least(greatest(coalesce(p_days, 30), 7), 365);
  v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 30), 7), 365));
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'days', v_days,
    'funnel', jsonb_build_object(
      'forms', (select count(*) from public.pre_applications where created_at >= v_since),
      'submitted', (select count(*) from public.applications where submitted_at >= v_since),
      'approved', (select count(*) from public.applications where submitted_at >= v_since and status in ('approved', 'sale_completed', 'expired')),
      'sales', (select count(*) from public.sales where created_at >= v_since and status <> 'cancelled'),
      'paid_off', (select count(*) from public.sales s where s.created_at >= v_since and s.status <> 'cancelled'
        and not exists (select 1 from public.installments i where i.sale_id = s.id and i.status not in ('paid', 'cancelled')))),
    'by_store', coalesce((select jsonb_agg(x order by (x ->> 'submitted')::int desc) from (
      select jsonb_build_object('store_id', st.id, 'store', st.name, 'submitted', count(a.*), 'approved', count(a.*) filter (where a.status in ('approved', 'sale_completed', 'expired')),
        'rejected', count(a.*) filter (where a.status = 'rejected'),
        'forms', (select count(*) from public.pre_applications p where p.store_id = st.id and p.created_at >= v_since)) as x
      from public.stores st left join public.applications a on a.store_id = st.id and a.submitted_at >= v_since
      where st.active and st.slug not like 'loja-teste-qa-%' group by st.id) q), '[]'::jsonb),
    'by_hour', coalesce((select jsonb_object_agg(h, n) from (select extract(hour from submitted_at at time zone 'America/Sao_Paulo')::int as h, count(*) as n from public.applications where submitted_at >= v_since group by 1) x), '{}'::jsonb),
    'by_weekday', coalesce((select jsonb_object_agg(w, n) from (select extract(dow from submitted_at at time zone 'America/Sao_Paulo')::int as w, count(*) as n from public.applications where submitted_at >= v_since group by 1) x), '{}'::jsonb),
    'by_city', coalesce((select jsonb_agg(x order by (x ->> 'cents')::bigint desc) from (
      select jsonb_build_object('city', coalesce(nullif(c.city, ''), 'sem cidade') || coalesce('/' || c.state, ''), 'sales', count(*), 'cents', sum(s.sale_amount_cents)) as x
      from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
      where s.created_at >= v_since and s.status <> 'cancelled' group by c.city, c.state order by sum(s.sale_amount_cents) desc limit 15) q), '[]'::jsonb),
    'by_segment', coalesce((select jsonb_agg(x) from (
      select jsonb_build_object('segment', coalesce(st.segment, 'outros'), 'sales', count(*), 'avg_cents', round(avg(s.sale_amount_cents))) as x
      from public.sales s join public.stores st on st.id = s.store_id where s.created_at >= v_since and s.status <> 'cancelled' group by st.segment) q), '[]'::jsonb),
    'agreements', jsonb_build_object('count', (select count(*) from public.agreements where created_at >= v_since),
      'discount_cents', (select coalesce(sum(discount_cents), 0) from public.agreements where created_at >= v_since),
      'total_cents', (select coalesce(sum(total_cents), 0) from public.agreements where created_at >= v_since)),
    'cancellations', jsonb_build_object('sales', (select count(*) from public.sales where status = 'cancelled' and created_at >= v_since),
      'requests', (select count(*) from public.sale_cancellation_requests where created_at >= v_since),
      'returns', (select count(*) from public.sale_cancellation_requests where created_at >= v_since and kind = 'devolucao')),
    'inactive_stores', coalesce((select jsonb_agg(jsonb_build_object('id', st.id, 'name', st.name, 'last', (select max(a.submitted_at) from public.applications a where a.store_id = st.id)))
      from public.stores st where st.active and st.slug not like 'loja-teste-qa-%'
        and not exists (select 1 from public.applications a where a.store_id = st.id and a.submitted_at > now() - interval '30 days')), '[]'::jsonb),
    'refusal_alerts', coalesce((select jsonb_agg(x) from (
      select jsonb_build_object('id', st.id, 'name', st.name, 'rejected', count(*) filter (where a.status = 'rejected'), 'decided', count(*)) as x
      from public.stores st join public.applications a on a.store_id = st.id
      where a.submitted_at >= v_since and a.status in ('approved', 'sale_completed', 'expired', 'rejected') and st.slug not like 'loja-teste-qa-%'
      group by st.id having count(*) >= 5 and count(*) filter (where a.status = 'rejected')::numeric / count(*) > 0.5) q), '[]'::jsonb),
    'contacts_to_fix', (select count(*) from public.customers c where length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) < 10 or coalesce(c.email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    'first_unpaid', coalesce((select jsonb_agg(x) from (
      select jsonb_build_object('application_id', s.application_id, 'name', c.full_name, 'store', st.name, 'due_on', i.due_on, 'cents', i.amount_cents) as x
      from public.installments i join public.sales s on s.id = i.sale_id join public.applications a on a.id = s.application_id
      join public.customers c on c.id = a.customer_id join public.stores st on st.id = s.store_id
      where i.installment_number = 1 and i.status not in ('paid', 'cancelled') and i.due_on < v_today and s.status = 'active' and i.agreement_id is null
      order by i.due_on limit 50) q), '[]'::jsonb)
  );
end; $$;

create or replace function public.store_month_summary(p_store_id uuid, p_month date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_from timestamptz := date_trunc('month', p_month::timestamp) at time zone 'America/Sao_Paulo';
  v_to timestamptz := (date_trunc('month', p_month::timestamp) + interval '1 month') at time zone 'America/Sao_Paulo';
  v_result jsonb;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  with eligible as (
    select id from public.stores where id = p_store_id or (p_store_id is null and active and slug not like 'loja-teste-qa-%')
  ), proposals as (
    select count(*) as submitted, count(*) filter (where a.status in ('approved', 'sale_completed', 'expired')) as approved
    from public.applications a join eligible e on e.id = a.store_id where a.submitted_at >= v_from and a.submitted_at < v_to
  ), sales as (
    select count(*) as quantity, coalesce(sum(s.sale_amount_cents), 0) as amount
    from public.sales s join eligible e on e.id = s.store_id where s.created_at >= v_from and s.created_at < v_to and s.status <> 'cancelled'
  ), payouts as (
    select coalesce(sum(p.amount_cents), 0) as amount from public.store_payouts p join eligible e on e.id = p.store_id
    where p.created_at >= v_from and p.created_at < v_to and p.status <> 'cancelled'
  ), forms as (
    select count(*) as quantity from public.pre_applications p join eligible e on e.id = p.store_id where p.created_at >= v_from and p.created_at < v_to
  )
  select jsonb_build_object('submitted', proposals.submitted, 'approved', proposals.approved, 'sales', sales.quantity,
    'sales_cents', sales.amount, 'payouts_cents', payouts.amount, 'forms', forms.quantity)
  into v_result from proposals, sales, payouts, forms;
  return v_result;
end $$;

create or replace function public.operator_monthly_series(p_months integer default 12, p_store_id uuid default null)
returns table (month date, applications bigint, approved bigint, rejected bigint, sales bigint, sold_cents bigint, overdue_cents bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_first date := (date_trunc('month', now() at time zone 'America/Sao_Paulo') - make_interval(months => least(greatest(coalesce(p_months, 12), 1), 36) - 1))::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with months as (
    select g.month::date as month from generate_series(v_first::timestamp, v_today::timestamp, interval '1 month') as g(month)
  ), apps as (
    select date_trunc('month', coalesce(a.submitted_at, a.created_at) at time zone 'America/Sao_Paulo')::date as month,
      count(*) as applications,
      count(*) filter (where a.status in ('approved', 'sale_completed', 'expired')) as approved,
      count(*) filter (where a.status = 'rejected') as rejected
    from public.applications a
    where a.status <> 'draft' and coalesce(a.submitted_at, a.created_at) >= (v_first::timestamp at time zone 'America/Sao_Paulo')
      and (p_store_id is null or a.store_id = p_store_id)
    group by 1
  ), sold as (
    select date_trunc('month', s.created_at at time zone 'America/Sao_Paulo')::date as month, count(*) as sales, sum(s.sale_amount_cents) as sold_cents
    from public.sales s
    where s.status <> 'cancelled' and s.created_at >= (v_first::timestamp at time zone 'America/Sao_Paulo')
      and (p_store_id is null or s.store_id = p_store_id)
    group by 1
  ), late as (
    select date_trunc('month', i.due_on)::date as month, sum(i.amount_cents) as overdue_cents
    from public.installments i
    where i.status not in ('paid', 'cancelled') and i.due_on < v_today and i.due_on >= v_first
      and (p_store_id is null or i.store_id = p_store_id)
    group by 1
  )
  select m.month, coalesce(a.applications, 0)::bigint, coalesce(a.approved, 0)::bigint, coalesce(a.rejected, 0)::bigint,
    coalesce(s.sales, 0)::bigint, coalesce(s.sold_cents, 0)::bigint, coalesce(l.overdue_cents, 0)::bigint
  from months m
  left join apps a on a.month = m.month
  left join sold s on s.month = m.month
  left join late l on l.month = m.month
  order by m.month;
end;
$$;

create or replace function public.application_request_list(
  p_page integer default 1,
  p_operator boolean default false,
  p_store_id uuid default null,
  p_query text default '',
  p_statuses text[] default null,
  p_management text default 'active',
  p_from date default null,
  p_to date default null,
  p_min bigint default null,
  p_max bigint default null,
  p_author uuid default null,
  p_waiting boolean default false,
  p_order text default 'recentes',
  p_pending_contract boolean default false,
  p_export boolean default false,
  p_ids uuid[] default null
)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_store uuid;
  v_query text := lower(trim(coalesce(p_query, '')));
  v_digits text := regexp_replace(v_query, '[^0-9]', '', 'g');
  v_now timestamptz := now();
  v_today date := (v_now at time zone 'America/Sao_Paulo')::date;
  v_recent timestamptz := v_now - interval '720 hours';
  v_previous timestamptz := v_now - interval '1440 hours';
  v_result jsonb;
begin
  if p_operator is null or p_export is null or p_waiting is null or p_pending_contract is null
    or p_management is null or p_management not in ('active', 'archived', 'discarded')
    or p_order is null or p_order not in ('recentes', 'antigas', 'cliente', 'valor')
    or length(v_query) > 100 or cardinality(p_ids) > 200 then
    raise exception 'invalid request list filters' using errcode = '22023';
  end if;

  if p_operator then
    if not (select private.is_operator()) or (p_export and not (select private.operator_can('credit'))) then
      raise exception 'operator access required' using errcode = '42501';
    end if;
    v_store := p_store_id;
  else
    v_store := (select private.current_store_id());
    if v_store is null or (p_store_id is not null and p_store_id <> v_store)
      or (p_export and not coalesce((select private.store_can('propostas_exportar')), false)) then
      raise exception 'store access required' using errcode = '42501';
    end if;
  end if;

  with matched as materialized (
    select a.id, a.protocol, a.status, a.store_id, a.customer_id, a.proposed_sale_amount_cents,
      a.proposed_installment_count, a.proposed_installment_cents, a.proposed_payment_frequency,
      a.customer_waiting, a.archived_at, a.discarded_at, a.submitted_at, a.created_at,
      c.full_name as customer_name, c.cpf, st.name as store_name, d.valid_until,
      case when not p_operator and a.status = 'approved' and d.valid_until < v_today
        then 'expired' else a.status end as display_status,
      a.customer_waiting and a.status in ('submitted', 'in_review') as waiting
    from public.applications a
    left join public.customers c on c.id = a.customer_id and c.store_id = a.store_id
    left join public.stores st on st.id = a.store_id
    left join lateral (
      select decision.valid_until
      from public.application_decisions decision
      where not p_operator and a.status = 'approved'
        and decision.application_id = a.id and decision.action = 'approved'
      order by decision.created_at desc, decision.id desc
      limit 1
    ) d on true
    where (v_store is null or a.store_id = v_store)
      and (p_operator or case p_management
        when 'archived' then a.archived_at is not null
        when 'discarded' then a.discarded_at is not null
        else a.archived_at is null and a.discarded_at is null end)
      and (p_author is null or a.created_by = p_author)
      and (p_from is null or a.created_at >= (p_from::timestamp at time zone 'America/Sao_Paulo'))
      and (p_to is null or a.created_at < ((p_to + 1)::timestamp at time zone 'America/Sao_Paulo'))
      and (p_min is null or a.proposed_sale_amount_cents >= p_min)
      and (p_max is null or a.proposed_sale_amount_cents <= p_max)
      and (p_ids is null or a.id = any(p_ids))
      and (v_query = '' or strpos(lower(c.full_name), v_query) > 0 or strpos(lower(a.protocol), v_query) > 0
        or (p_operator and strpos(lower(st.name), v_query) > 0)
        or (length(v_digits) >= 3 and strpos(c.cpf, v_digits) > 0)
        or (not p_operator and length(v_digits) >= 8 and strpos(c.phone, right(v_digits, 8)) > 0))
  ), base as materialized (
    select * from matched where not p_waiting or waiting
  ), filtered as materialized (
    select b.* from base b
    where (p_statuses is null or b.display_status = any(p_statuses))
      and (not p_pending_contract or (b.status = 'sale_completed' and exists (
        select 1
        from public.sales sale
        join public.sale_contracts contract on contract.sale_id = sale.id
        where sale.application_id = b.id and contract.status = 'pending'
      )))
  ), totals as (
    select count(*) as n, greatest(1, (count(*) + 49) / 50) as pages from filtered
  ), bounds as (
    select n, case when p_export then 1 else greatest(1, least(coalesce(p_page, 1), pages)) end as page from totals
  ), chosen as (
    select f.* from filtered f
    order by case when p_order = 'valor' then f.proposed_sale_amount_cents end desc,
      case when p_order = 'cliente' then coalesce(f.customer_name, '') collate pg_catalog."pt-BR-x-icu" end,
      case when p_order = 'antigas' then f.created_at end,
      f.created_at desc, f.id
    limit case when p_export then 5000 else 50 end
    offset (select (page - 1) * 50 from bounds)
  ), items as (
    select c.*,
      case when not p_export and not p_operator then a.sale_description end as sale_description,
      sale.status as sale_status, sale.entry_cents, sale.entry_status, sale.entry_charge_method, contract.status as contract_status,
      assignment.user_id as assigned_to,
      case when analyst.user_id is not null then coalesce(analyst.display_name, 'Operador') end as analyst_name
    from chosen c
    left join public.applications a on not p_export and not p_operator and a.id = c.id
    left join public.sales sale on not p_export and not p_operator
      and c.status = 'sale_completed' and sale.application_id = c.id
    left join public.sale_contracts contract on contract.sale_id = sale.id
    left join public.application_assignments assignment on p_operator and assignment.application_id = c.id
    left join public.user_memberships analyst on analyst.user_id = assignment.user_id
  ), status_counts as (
    select display_status, count(*) as n from base where not p_export group by display_status
  ), sent as materialized (
    select id, store_id, store_name, status, submitted_at,
      (submitted_at at time zone 'America/Sao_Paulo')::date as submitted_day
    from matched
    where p_operator and not p_export and status <> 'draft'
      and submitted_at >= ((v_today - 89)::timestamp at time zone 'America/Sao_Paulo')
      and submitted_at <= v_now
  ), cohorts as (
    select s.*, s.submitted_at >= v_recent as recent, exists (
      select 1
      from public.sales sale
      join public.sale_contracts contract on contract.sale_id = sale.id
      where sale.application_id = s.id and contract.status = 'accepted'
    ) as accepted
    from sent s where s.submitted_at >= v_previous
  ), funnel as (
    select recent, jsonb_build_array(count(*), count(*) filter (where status in ('approved', 'sale_completed', 'expired')),
      count(*) filter (where accepted), count(*) filter (where status = 'sale_completed')) as stages
    from cohorts group by recent
  ), daily as (
    select submitted_day, count(*) as n from sent group by submitted_day
  ), stores as (
    select store_id as id, coalesce(store_name, 'Loja') as name, count(*) as sent,
      count(*) filter (where status in ('approved', 'sale_completed', 'expired')) as approved
    from sent where submitted_at >= v_recent
    group by store_id, store_name order by sent desc, store_id limit 10
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(to_jsonb(i) - 'waiting' order by
      case when p_order = 'valor' then i.proposed_sale_amount_cents end desc,
      case when p_order = 'cliente' then coalesce(i.customer_name, '') collate pg_catalog."pt-BR-x-icu" end,
      case when p_order = 'antigas' then i.created_at end,
      i.created_at desc, i.id) from items i), '[]'::jsonb),
    'count', bounds.n, 'page', bounds.page,
    'status_counts', coalesce((select jsonb_object_agg(display_status, n) from status_counts), '{}'::jsonb),
    'waiting_count', (select count(*) from matched where not p_export and waiting),
    'first_open_id', (select id from filtered where p_operator and not p_export
      and status in ('submitted', 'in_review', 'needs_information') order by created_at desc, id limit 1),
    'store_name', (select name from public.stores where p_operator and not p_export and id = v_store),
    'current_funnel', coalesce((select stages from funnel where recent), '[0,0,0,0]'::jsonb),
    'previous_funnel', coalesce((select stages from funnel where not recent), '[0,0,0,0]'::jsonb),
    'daily', coalesce((select jsonb_object_agg(submitted_day::text, n) from daily), '{}'::jsonb),
    'store_rates', coalesce((select jsonb_agg(to_jsonb(s) order by s.sent desc, s.id) from stores s), '[]'::jsonb)
  ) into v_result
  from bounds;

  return v_result;
end;
$$;
