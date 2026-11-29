-- Pending work of every unit the network administration manages, for the daily "Pendências da rede" screen.
-- Read-only. Same scope as the network reports (private.network_units); counts are complete, the list is capped.
create function public.store_network_pending(p_store uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_units uuid[];
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_result jsonb;
begin
  select array_agg(u.store_id) into v_units from private.network_units() u
  where p_store is null or u.store_id = p_store;
  if v_units is null then
    raise exception 'network administration required for this report' using errcode = '42501';
  end if;

  -- Amounts go out as strings so JavaScript keeps every cent. "detail_id" is the request opened in the unit.
  with items(store_id, kind, id, detail_id, reference, since, amount_cents, extra) as (
    select a.store_id, 'documents_requested', a.id, a.id, a.protocol, a.updated_at, a.proposed_sale_amount_cents, null::integer
    from public.applications a
    where a.store_id = any(v_units) and a.status = 'needs_information' and a.archived_at is null and a.discarded_at is null

    union all
    select a.store_id, 'approval_expiring', a.id, a.id, a.protocol, d.valid_until::timestamp at time zone 'America/Sao_Paulo',
      d.approved_sale_amount_cents, (d.valid_until - v_today)
    from public.applications a
    cross join lateral (
      select decision.valid_until, decision.approved_sale_amount_cents from public.application_decisions decision
      where decision.application_id = a.id and decision.store_id = a.store_id and decision.action = 'approved'
      order by decision.created_at desc, decision.id desc limit 1
    ) d
    where a.store_id = any(v_units) and a.status = 'approved' and a.archived_at is null and a.discarded_at is null
      and d.valid_until between v_today and v_today + 2

    union all
    select s.store_id, 'contract_pending', s.id, a.id, a.protocol, c.created_at, s.sale_amount_cents, null
    from public.sales s
    join public.applications a on a.id = s.application_id and a.store_id = s.store_id
    join public.sale_contracts c on c.sale_id = s.id and c.store_id = s.store_id
    where s.store_id = any(v_units) and s.status = 'active' and c.status = 'pending'

    union all
    select s.store_id, 'entry_pending', s.id, a.id, a.protocol, c.accepted_at, s.entry_cents, null
    from public.sales s
    join public.applications a on a.id = s.application_id and a.store_id = s.store_id
    join public.sale_contracts c on c.sale_id = s.id and c.store_id = s.store_id
    where s.store_id = any(v_units) and s.status = 'active' and c.status = 'accepted'
      and s.entry_status = 'pending' and s.entry_cents > 0

    union all
    select s.store_id, 'delivery_pending', s.id, a.id, a.protocol, coalesce(s.entry_paid_at, c.accepted_at), s.sale_amount_cents, null
    from public.sales s
    join public.applications a on a.id = s.application_id and a.store_id = s.store_id
    join public.sale_contracts c on c.sale_id = s.id and c.store_id = s.store_id
    where s.store_id = any(v_units) and s.status = 'active' and c.status = 'accepted'
      and s.entry_status in ('paid', 'not_required')
      and not exists (select 1 from public.sale_deliveries d where d.sale_id = s.id and d.delivered_on is not null)

    union all
    select s.store_id, case when x.first_due < v_today then 'installments_overdue' else 'installments_due_today' end,
      s.id, a.id, a.protocol, x.first_due::timestamp at time zone 'America/Sao_Paulo', x.cents, x.count
    from public.sales s
    join public.applications a on a.id = s.application_id and a.store_id = s.store_id
    cross join lateral (
      select min(i.due_on) as first_due, sum(i.amount_cents)::bigint as cents, count(*)::integer as count
      from public.installments i
      where i.sale_id = s.id and i.agreement_id is null and i.status not in ('paid', 'cancelled') and i.due_on <= v_today
    ) x
    where s.store_id = any(v_units) and s.status = 'active' and x.first_due is not null

    union all
    select t.store_id, 'support_answered', t.id, t.id, t.subject, t.last_message_at, null::bigint, null
    from public.support_tickets t
    where t.store_id = any(v_units) and t.status = 'answered'

    union all
    select f.store_id, 'form_waiting', f.id, f.id, f.full_name, f.created_at, f.amount_cents, null
    from public.pre_applications f
    where f.store_id = any(v_units) and f.status = 'new'
  ), ranked as (
    select i.*, array_position(array['installments_overdue', 'documents_requested', 'approval_expiring', 'entry_pending',
      'contract_pending', 'installments_due_today', 'delivery_pending', 'support_answered', 'form_waiting'], i.kind) as priority
    from items i
  )
  select jsonb_build_object(
    'today', v_today,
    'counts', coalesce((select jsonb_agg(jsonb_build_object('store_id', c.store_id, 'kind', c.kind, 'count', c.n, 'cents', c.cents::text)
        order by c.store_id, c.kind)
      from (select r.store_id, r.kind, count(*) as n, coalesce(sum(r.amount_cents), 0) as cents from ranked r group by r.store_id, r.kind) c), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('store_id', l.store_id, 'kind', l.kind, 'id', l.id, 'detail_id', l.detail_id,
        'reference', l.reference, 'since', l.since, 'amount_cents', l.amount_cents::text, 'extra', l.extra) order by l.priority, l.since nulls last, l.id)
      from (select * from ranked r order by r.priority, r.since nulls last, r.id limit 200) l), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.store_network_pending(uuid) from public, anon;
grant execute on function public.store_network_pending(uuid) to authenticated;
