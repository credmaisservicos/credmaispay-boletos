-- Generated from supabase/sql-functions by scripts/sql-function-files.mjs. Grants and drops go below by hand.

-- function: private.operator_receivable_rows
CREATE OR REPLACE FUNCTION private.operator_receivable_rows(p_today date, p_store_id uuid, p_from date, p_to date, p_query text)
RETURNS TABLE(id uuid, store_id uuid, sale_id uuid, installment_number integer, due_on date, amount_cents bigint,
  status text, paid_method text, kind text, view text, period_day date)
    LANGUAGE sql STABLE SECURITY INVOKER
    SET search_path TO ''
    AS $$
  -- Sale entries have their own ledger. A renegotiation replaces the original rows, never adds to them.
  with items as (
    select i.id, i.store_id, i.sale_id, i.installment_number, i.due_on, i.amount_cents, i.paid_amount_cents,
           i.status::text as status, i.paid_method::text as paid_method, i.paid_at, 'installment'::text as kind
    from public.installments i
    where i.status <> 'cancelled' and i.agreement_id is null and (p_store_id is null or i.store_id=p_store_id)
    union all
    select i.id, i.store_id, a.sale_id, i.number, i.due_on, i.amount_cents, i.paid_amount_cents,
           i.status::text, i.paid_method::text, i.paid_at, case when i.is_entry then 'agreement_entry' else 'agreement' end
    from public.agreement_installments i join public.agreements a on a.id=i.agreement_id and a.store_id=i.store_id
    where (i.status='paid' or (i.status='open' and a.status='active')) and (p_store_id is null or i.store_id=p_store_id)
  )
  select i.id, i.store_id, i.sale_id, i.installment_number, i.due_on,
    case when i.status='paid' then coalesce(i.paid_amount_cents, i.amount_cents) else i.amount_cents end,
    i.status, i.paid_method, i.kind,
    case when i.status='paid' then 'pagos' when d.day<p_today then 'atrasados' else 'proximos' end, d.day
  from items i
  cross join lateral (select case when i.status='paid' then (i.paid_at at time zone 'America/Sao_Paulo')::date
                            else private.collection_effective_due_on(i.due_on) end as day offset 0) d
  where (select private.is_operator()) and (p_from is null or d.day>=p_from) and (p_to is null or d.day<=p_to)
    and (p_query is null or exists (
      select 1 from public.sales s
      join public.applications a on a.id=s.application_id and a.store_id=s.store_id
      left join public.customers c on c.id=a.customer_id and c.store_id=s.store_id
      join public.stores st on st.id=s.store_id
      where s.id=i.sale_id and s.store_id=i.store_id and
        (strpos(lower(c.full_name),p_query)>0 or strpos(lower(a.protocol),p_query)>0 or strpos(lower(st.name),p_query)>0)
    ));
$$;
-- end function: private.operator_receivable_rows

-- function: public.operator_receivables_summary
CREATE OR REPLACE FUNCTION public.operator_receivables_summary(p_store_id uuid DEFAULT NULL::uuid, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date) RETURNS TABLE(store_id uuid, view text, installment_count bigint, amount_cents bigint)
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select i.store_id, i.view, count(*)::bigint, sum(i.amount_cents)::bigint
  from private.operator_receivable_rows(v_today, p_store_id, p_from, p_to, null) i
  group by i.store_id, i.view;
end;
$$;
-- end function: public.operator_receivables_summary

-- function: public.operator_billing_installment_page
CREATE OR REPLACE FUNCTION public.operator_billing_installment_page(p_today date, p_store_id uuid, p_day date, p_filter text, p_query text, p_page integer, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare
  v_query text := nullif(lower(left(p_query, 100)), '');
  v_ascending boolean := p_filter not in ('pagas', 'todas');
begin
  if not (select private.is_operator()) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  -- Recebimentos includes agreements. Keep them out of the ordinary boleto actions.
  if p_today is not null and p_filter in ('recebimentos:pagos','recebimentos:atrasados','recebimentos:proximos') then
    return (
      with items as materialized (
        select * from private.operator_receivable_rows(p_today,p_store_id,p_from,p_to,v_query)
      ), summary as (
        select i.store_id, i.view, count(*) as installment_count, sum(i.amount_cents) as amount_cents
        from items i group by i.store_id, i.view
      ), selected as (
        select * from items where view=split_part(p_filter,':',2)
      ), counts as (
        select count(*) as total from selected
      ), page as (
        select total, least(greatest(1,coalesce(p_page,1)),greatest(0,total-1)/50+1) as number from counts
      ), rows as (
        select * from selected
        order by case when view='pagos' then period_day end desc, period_day, id
        limit 50 offset (((select number from page)-1)*50)
      )
      select jsonb_build_object('page',p.number,'total',p.total,
        'summary',coalesce((select jsonb_agg(to_jsonb(s)) from summary s),'[]'::jsonb),
        'rows',coalesce((select jsonb_agg(to_jsonb(r) order by case when r.view='pagos' then r.period_day end desc, r.period_day, r.id) from rows r),'[]'::jsonb))
      from page p
    );
  end if;
  if p_today is null or p_filter is null
    or p_filter not in ('cobrar', 'futuras', 'abertas', 'vencidas', 'semana', 'proximas', 'sem-boleto', 'pagas', 'todas') then
    raise exception 'invalid installment filters' using errcode = '22023';
  end if;

  return (
    with filtered as not materialized (
      select i.id, i.store_id, i.sale_id, i.installment_number, i.due_on, i.amount_cents,
        i.status, i.boleto_url, i.digitable_line, i.paid_method
      from public.installments i
      where (p_store_id is null or i.store_id = p_store_id)
        and (p_day is null or i.due_on = p_day)
        -- Period: payment date for paid installments, due date for the others.
        and (p_from is null or (case when p_filter = 'pagas' then (i.paid_at at time zone 'America/Sao_Paulo')::date else i.due_on end) >= p_from)
        and (p_to is null or (case when p_filter = 'pagas' then (i.paid_at at time zone 'America/Sao_Paulo')::date else i.due_on end) <= p_to)
        and case p_filter
          when 'abertas' then i.status not in ('paid', 'cancelled')
          when 'cobrar' then i.status not in ('paid', 'cancelled') and i.due_on <= p_today + 30
          when 'futuras' then i.status not in ('paid', 'cancelled') and i.due_on > p_today + 30
          when 'vencidas' then i.status not in ('paid', 'cancelled') and i.due_on < p_today and private.collection_effective_due_on(i.due_on) < p_today
          when 'semana' then i.status not in ('paid', 'cancelled') and private.collection_effective_due_on(i.due_on) between p_today and p_today + 7
          when 'proximas' then i.status not in ('paid', 'cancelled') and private.collection_effective_due_on(i.due_on) >= p_today
          when 'sem-boleto' then i.status = 'scheduled' and i.boleto_url is null
          when 'pagas' then i.status = 'paid'
          else true
        end
        and (v_query is null or exists (
          select 1
          from public.sales s
          left join public.applications a on a.id = s.application_id and a.store_id = s.store_id
          left join public.customers c on c.id = a.customer_id and c.store_id = s.store_id
          left join public.stores st on st.id = s.store_id
          where s.id = i.sale_id and s.store_id = i.store_id
            and (strpos(lower(c.full_name), v_query) > 0 or strpos(lower(a.protocol), v_query) > 0
              or strpos(lower(st.name), v_query) > 0)
        ))
    ), counts as (
      select count(*) as total from filtered
    ), page as (
      select total, least(greatest(1, least(coalesce(p_page, 1), 1000000)), greatest(0, total - 1) / 50 + 1) as number
      from counts
    ), rows as (
      select f.* from filtered f
      order by case when v_ascending then f.due_on end, case when not v_ascending then f.due_on end desc, f.id
      limit 50 offset (((select number from page) - 1) * 50)
    )
    select jsonb_build_object('page', p.number, 'total', p.total, 'rows', coalesce((
      select jsonb_agg(to_jsonb(r) order by case when v_ascending then r.due_on end,
        case when not v_ascending then r.due_on end desc, r.id)
      from rows r
    ), '[]'::jsonb))
    from page p
  );
end;
$$;
-- end function: public.operator_billing_installment_page

-- function: public.operator_dashboard
CREATE OR REPLACE FUNCTION public.operator_dashboard(p_since date) RETURNS TABLE(store_id uuid, store_name text, store_active boolean, applications bigint, approved bigint, rejected bigint, cancelled bigint, avg_review_minutes numeric, sales bigint, sold_cents bigint, received_cents bigint, credmais_share_cents bigint, open_cents bigint, overdue_cents bigint, payout_pending_cents bigint, payout_completed_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
  ), receivables as materialized (
    select r.* from private.operator_receivable_rows(v_today, null, null, null, null) r
    where r.view <> 'pagos' or r.period_day between coalesce(p_since, v_today - 30) and v_today
  ), received as (
    select i.store_id, sum(i.amount_cents) as installment_cents,
           sum(i.amount_cents - coalesce(p.amount_cents, ap.amount_cents, 0)) as share_cents
    from receivables i
    left join public.store_payouts p on i.kind='installment' and p.installment_id=i.id and p.status<>'cancelled'
    left join public.store_payouts ap on i.kind<>'installment' and ap.agreement_installment_id=i.id and ap.status<>'cancelled'
    where i.view='pagos'
    group by i.store_id
  ), entries as (
    select s.store_id, sum(s.entry_cents) as entry_cents, sum(s.entry_cents - coalesce(p.amount_cents, 0)) as share_cents
    from public.sales s
    left join public.store_payouts p on p.sale_id = s.id and p.source = 'entry' and p.status <> 'cancelled'
    where s.entry_status = 'paid' and s.entry_paid_at >= v_since
      and s.entry_paid_at < ((v_today + 1)::timestamp at time zone 'America/Sao_Paulo')
    group by s.store_id
  ), advances as (
    select p.store_id, sum(p.amount_cents) as advance_cents
    from public.store_payouts p
    where p.source = 'advance' and p.status = 'completed' and p.completed_at >= v_since
    group by p.store_id
  ), balances as (
    select i.store_id, sum(i.amount_cents) as open_cents,
      sum(i.amount_cents) filter (where i.view='atrasados') as overdue_cents
    from receivables i where i.view <> 'pagos' group by i.store_id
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
$$;
-- end function: public.operator_dashboard

-- function: public.billing_summary
CREATE OR REPLACE FUNCTION public.billing_summary(p_store_id uuid DEFAULT NULL::uuid) RETURNS TABLE(bucket text, installment_count bigint, amount_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare
  v_scope uuid := private.summary_store_scope(p_store_id);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) and not (select private.store_can('financeiro_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  return query
  with scoped as (
    select i.status, case when i.status not in ('paid', 'cancelled') then private.collection_effective_due_on(i.due_on) end as due_on, i.amount_cents, i.boleto_url
    from public.installments i
    where (v_scope is null and (select private.is_operator())) or i.store_id = v_scope
  ), buckets as (
    select 'open'::text as b, s.amount_cents from scoped s where s.status not in ('paid', 'cancelled')
    union all select 'overdue', s.amount_cents from scoped s where s.status not in ('paid', 'cancelled') and s.due_on < v_today
    union all select 'week', s.amount_cents from scoped s where s.status not in ('paid', 'cancelled') and s.due_on between v_today and v_today + 7
    union all select 'no_boleto', s.amount_cents from scoped s where s.status = 'scheduled' and s.boleto_url is null
    union all select 'paid', s.amount_cents from scoped s where s.status = 'paid'
    union all select 'all', s.amount_cents from scoped s
  )
  select labels.b, count(buckets.amount_cents), coalesce(sum(buckets.amount_cents), 0)::bigint
  from (values ('open'), ('overdue'), ('week'), ('no_boleto'), ('paid'), ('all')) as labels(b)
  left join buckets on buckets.b = labels.b
  group by labels.b;
end;
$$;
-- end function: public.billing_summary

-- function: public.collection_queue_today
CREATE OR REPLACE FUNCTION public.collection_queue_today() RETURNS TABLE(sale_id uuid, application_id uuid, store_name text, customer_name text, phone text, overdue_cents bigint, overdue_count bigint, max_days_late integer, last_contact_at timestamp with time zone, promised_on date, broken_promise boolean, priority integer)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with overdue as (
    select i.sale_id, sum(i.amount_cents)::bigint as cents, count(*) as items, max(v_today - private.collection_effective_due_on(i.due_on)) as days
    from public.installments i join public.sales s on s.id = i.sale_id
    where s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null and i.due_on < v_today and private.collection_effective_due_on(i.due_on) < v_today
    group by i.sale_id
  ), contact as (
    select distinct on (cc.sale_id) cc.sale_id, cc.created_at, cc.promised_on, cc.promise_status
    from public.collection_contacts cc order by cc.sale_id, cc.created_at desc
  )
  select o.sale_id, s.application_id, st.name, c.full_name, c.phone, o.cents, o.items, o.days, ct.created_at, ct.promised_on,
    coalesce(ct.promised_on < v_today and ct.promise_status in ('open', 'broken'), false),
    (case when ct.promised_on < v_today and ct.promise_status in ('open', 'broken') then 1000 else 0 end
     + case when ct.promised_on = v_today then 800 else 0 end
     + case when ct.created_at is null then 300 when ct.created_at < now() - interval '3 days' then 200 else 0 end
     + least(o.days, 120) * 3)::integer
  from overdue o
  join public.sales s on s.id = o.sale_id
  join public.applications a on a.id = s.application_id
  join public.customers c on c.id = a.customer_id
  join public.stores st on st.id = s.store_id
  left join contact ct on ct.sale_id = o.sale_id
  where not (ct.promised_on is not null and ct.promised_on > v_today and ct.promise_status = 'open')
    and not exists (select 1 from public.agreements ag where ag.sale_id = o.sale_id and ag.status = 'active')
  order by 12 desc, o.cents desc
  limit 200;
end; $$;
-- end function: public.collection_queue_today

-- function: public.enqueue_overdue_store_webhooks
CREATE OR REPLACE FUNCTION public.enqueue_overdue_store_webhooks(p_limit integer DEFAULT 200) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_item record;
  v_count integer:=0;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_limit is null or p_limit not between 1 and 1000 then raise exception 'invalid limit' using errcode='22023'; end if;
  for v_item in
    select i.id,i.store_id,i.sale_id from public.installments i
    where i.due_on<v_today and private.collection_effective_due_on(i.due_on) between v_today-30 and v_today-1 and i.status not in ('paid','cancelled')
      and exists (select 1 from private.store_webhook_endpoints e where e.store_id=i.store_id and e.disabled_at is null)
      and not exists (select 1 from private.store_webhook_overdue_sent s where s.installment_id=i.id)
    order by i.due_on,i.id limit p_limit
    for update of i skip locked
  loop
    insert into private.store_webhook_overdue_sent(installment_id) values(v_item.id) on conflict do nothing;
    if found then
      perform private.enqueue_store_webhook(v_item.store_id,'parcela.vencida',
        jsonb_build_object('sale_id',v_item.sale_id,'installment_id',v_item.id));
      v_count:=v_count+1;
    end if;
  end loop;
  return v_count;
end;
$$;
-- end function: public.enqueue_overdue_store_webhooks

-- function: public.operator_overdue_workbench
CREATE OR REPLACE FUNCTION public.operator_overdue_workbench(p_query text, p_store_id uuid, p_min_days integer, p_max_days integer, p_page integer, p_selected uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_result jsonb;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_page is null or p_page not between 1 and 1000000 or p_query is null or length(p_query) > 100
    or p_min_days is null or p_min_days not between 1 and 91 or p_max_days < p_min_days then
    raise exception 'invalid overdue filters' using errcode = '22023';
  end if;

  with overdue as materialized (
    select i.id, i.store_id, i.sale_id, i.installment_number, i.due_on, i.amount_cents, i.boleto_url, i.written_off_at,
      v_today - private.collection_effective_due_on(i.due_on) as late_days
    from public.installments i
    where i.status not in ('paid', 'cancelled') and i.due_on < v_today and private.collection_effective_due_on(i.due_on) < v_today
  ), filtered as materialized (
    select o.* from overdue o
    where (p_store_id is null or o.store_id = p_store_id) and o.late_days >= p_min_days
      and (p_max_days is null or o.late_days <= p_max_days)
      and (p_query = '' or exists (
        select 1 from public.sales s
        join public.applications a on a.id = s.application_id
        join public.customers c on c.id = a.customer_id
        join public.stores st on st.id = s.store_id
        where s.id = o.sale_id and (
          strpos(lower(c.full_name), lower(p_query)) > 0 or strpos(lower(a.protocol), lower(p_query)) > 0
          or strpos(lower(st.name), lower(p_query)) > 0
        )
      ))
  ), page as (
    select * from filtered order by due_on, id limit 50 offset (p_page::bigint - 1) * 50
  ), overdue_sales as (
    select sale_id, count(*) as installment_count from overdue group by sale_id
  ), latest_contact as materialized (
    select c.id, c.sale_id, c.installment_id, c.channel, c.outcome, c.promised_on, c.note, c.created_at, c.promise_status
    from overdue_sales s
    cross join lateral (
      select * from public.collection_contacts c where c.sale_id = s.sale_id order by c.created_at desc, c.id desc limit 1
    ) c
  ), promises as materialized (
    select * from latest_contact where promise_status = 'open' and promised_on <= v_today
  ), agenda as (
    select * from promises order by promised_on, id limit 20
  ), ranked as (
    select store_id as id, sum(amount_cents) as cents from overdue group by store_id
    order by cents desc, id limit 6
  ), aging as (
    select case when late_days <= 7 then 1 when late_days <= 15 then 2 when late_days <= 30 then 3
                when late_days <= 60 then 4 when late_days <= 90 then 5 else 6 end as bucket,
      count(*) as count, sum(amount_cents) as cents
    from overdue group by 1
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(to_jsonb(page) order by due_on, id) from page), '[]'::jsonb),
    'total', (select count(*) from filtered),
    'total_count', (select count(*) from overdue),
    'total_cents', (select coalesce(sum(amount_cents), 0) from overdue),
    'aging', coalesce((select jsonb_agg(to_jsonb(aging) order by bucket) from aging), '[]'::jsonb),
    'store_rank', coalesce((select jsonb_agg(to_jsonb(ranked) order by cents desc, id) from ranked), '[]'::jsonb),
    'no_contact', (select count(*) from overdue_sales where not exists (select 1 from latest_contact c where c.sale_id = overdue_sales.sale_id)),
    'promises_due', (select count(*) from promises),
    'agenda', coalesce((select jsonb_agg(to_jsonb(agenda) order by promised_on, id) from agenda), '[]'::jsonb),
    'contacts', coalesce((select jsonb_agg(to_jsonb(c)) from latest_contact c where c.sale_id in (select sale_id from page)), '[]'::jsonb),
    'picked', (select to_jsonb(o) from overdue o where o.id = p_selected),
    'picked_siblings', (select s.installment_count from overdue_sales s join overdue o on o.sale_id = s.sale_id where o.id = p_selected)
  ) into v_result;
  return v_result;
end
$$;
-- end function: public.operator_overdue_workbench

-- function: public.overdue_buckets
CREATE OR REPLACE FUNCTION public.overdue_buckets(p_mins integer[], p_maxs integer[]) RETURNS TABLE(bucket integer, item_count bigint, amount_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if coalesce(array_length(p_mins, 1), 0) <> coalesce(array_length(p_maxs, 1), 0) or coalesce(array_length(p_mins, 1), 0) > 20 then
    raise exception 'invalid buckets' using errcode = '22023';
  end if;
  return query
  select b.ord::integer, count(x.id)::bigint, coalesce(sum(x.amount_cents), 0)::bigint
  from unnest(p_mins, p_maxs) with ordinality as b(min_days, max_days, ord)
  left join public.installments x on x.due_on < v_today and x.status not in ('paid', 'cancelled') and x.written_off_at is null
    and v_today - private.collection_effective_due_on(x.due_on) between b.min_days and b.max_days
  group by b.ord order by b.ord;
end;
$$;
-- end function: public.overdue_buckets

-- function: public.store_overdue_customers
CREATE OR REPLACE FUNCTION public.store_overdue_customers(p_query text DEFAULT ''::text, p_min_days integer DEFAULT NULL::integer, p_min_cents bigint DEFAULT NULL::bigint, p_page integer DEFAULT 1, p_export boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $_$
declare
  v_store uuid:=(select private.current_store_id());
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_search text:=lower(btrim(coalesce(p_query,'')));
  v_digits text:=case when v_search ~ '^[0-9./ -]+$' then regexp_replace(v_search,'\D','','g') else '' end;
  v_page_size constant integer:=20;
  v_export_limit constant integer:=10000;
  v_result jsonb;
begin
  if v_store is null or not (select private.store_can('financeiro_ler'))
    or (p_export is true and not (select private.store_can('financeiro_exportar'))) then
    raise exception 'overdue customer access required' using errcode='42501';
  end if;
  if length(v_search)>100 or p_min_days not between 1 and 99999 or p_min_cents not between 0 and 99999999999
    or p_page is null or p_page not between 1 and 100000 or p_export is null then
    raise exception 'invalid overdue filters' using errcode='22023';
  end if;

  with due_items as (
    select s.application_id,private.collection_effective_due_on(i.due_on) as due_on,i.amount_cents
    from public.installments i join public.sales s on s.id=i.sale_id and s.store_id=i.store_id
    where i.store_id=v_store and s.status='active' and i.status not in ('paid','cancelled')
      and i.agreement_id is null and i.due_on<v_today and private.collection_effective_due_on(i.due_on)<v_today
    union all
    select s.application_id,private.collection_effective_due_on(i.due_on) as due_on,i.amount_cents
    from public.agreement_installments i join public.agreements a on a.id=i.agreement_id and a.store_id=i.store_id
    join public.sales s on s.id=a.sale_id and s.store_id=a.store_id
    where i.store_id=v_store and s.status='active' and a.status='active' and i.status not in ('paid','cancelled') and i.due_on<v_today and private.collection_effective_due_on(i.due_on)<v_today
  ), totals as (
    select ap.customer_id,min(i.due_on) as oldest_due_on,count(*) as overdue_count,sum(i.amount_cents)::bigint as overdue_cents
    from due_items i join public.applications ap on ap.id=i.application_id and ap.store_id=v_store group by ap.customer_id
  ), filtered as materialized (
    select c.id,c.full_name,c.cpf,c.phone,c.neighborhood,t.oldest_due_on,v_today-t.oldest_due_on as overdue_days,t.overdue_count,t.overdue_cents
    from totals t join public.customers c on c.id=t.customer_id and c.store_id=v_store
    where (p_min_days is null or v_today-t.oldest_due_on>=p_min_days) and (p_min_cents is null or t.overdue_cents>=p_min_cents)
      and (v_search='' or strpos(lower(c.full_name),v_search)>0 or (length(v_digits)>=3 and strpos(c.cpf,v_digits)>0))
  ), bounds as (
    select count(*) as n,least(p_page,greatest(1,(count(*)+v_page_size-1)/v_page_size)) as page from filtered
  ), picked as (
    select * from filtered order by full_name,id
    limit (case when p_export then v_export_limit+1 else v_page_size end)
    offset (select case when p_export then 0 else (page-1)*v_page_size end from bounds)
  )
  select jsonb_build_object('count',b.n,'page',case when p_export then 1 else b.page end,'rows',coalesce((
    select jsonb_agg(case when p_export then to_jsonb(p)-array['cpf','phone','neighborhood'] else to_jsonb(p) end order by p.full_name,p.id) from picked p
  ),'[]'::jsonb)) into v_result from bounds b;
  if p_export and (v_result->>'count')::bigint>v_export_limit then raise exception 'overdue export row limit' using errcode='54000'; end if;
  return v_result;
end;
$_$;
-- end function: public.store_overdue_customers

-- function: public.list_store_api_changes
CREATE OR REPLACE FUNCTION public.list_store_api_changes(p_key_id uuid, p_resource text, p_since timestamp with time zone, p_limit integer, p_after_at timestamp with time zone, p_after_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid; v_scope text; v_until timestamptz:=now()-interval '60 seconds'; v_result jsonb;
begin
  v_scope:=case p_resource when 'vendas' then 'vendas:ler' when 'antecipacoes' then 'antecipacoes:ler' when 'produtos' then 'produtos:ler'
    when 'clientes' then 'clientes:ler' when 'parcelas' then 'parcelas:ler' end;
  if v_scope is null or p_since is null or not isfinite(p_since) or p_limit is null or p_limit not between 1 and 100
    or (p_after_at is null)<>(p_after_id is null) or (p_after_at is not null and (not isfinite(p_after_at) or p_after_at<p_since)) then
    raise exception 'invalid page' using errcode='22023';
  end if;
  v_store:=private.store_api_read_unit(p_key_id,v_scope);
  with items as materialized (
    (select coalesce(s.updated_at,s.created_at) as changed_at,s.id,jsonb_build_object('id',s.id,'status',s.status,'created_at',s.created_at,
      'updated_at',coalesce(s.updated_at,s.created_at),'sale_amount_cents',s.sale_amount_cents,'protocol',a.protocol) as item
      from public.sales s join public.applications a on a.store_id=s.store_id and a.id=s.application_id
      where p_resource='vendas' and s.store_id=v_store and coalesce(s.updated_at,s.created_at)>=p_since and coalesce(s.updated_at,s.created_at)<v_until
      and (p_after_at is null or (coalesce(s.updated_at,s.created_at),s.id)>(p_after_at,p_after_id))
      order by coalesce(s.updated_at,s.created_at),s.id limit (p_limit+1))
    union all
    (select coalesce(p.updated_at,p.created_at),p.id,jsonb_build_object('id',p.id,'sale_id',p.sale_id,'status',p.status,'created_at',p.created_at,
      'updated_at',coalesce(p.updated_at,p.created_at),'completed_at',p.completed_at,'amount_cents',p.amount_cents,'gross_cents',p.gross_cents,
      'commission_cents',p.commission_cents)
      from public.store_payouts p where p_resource='antecipacoes' and p.store_id=v_store and p.source='advance'
      and coalesce(p.updated_at,p.created_at)>=p_since and coalesce(p.updated_at,p.created_at)<v_until
      and (p_after_at is null or (coalesce(p.updated_at,p.created_at),p.id)>(p_after_at,p_after_id))
      order by coalesce(p.updated_at,p.created_at),p.id limit (p_limit+1))
    union all
    (select p.updated_at,p.id,jsonb_build_object('id',p.id,'name',p.name,'sku',p.sku,'brand',p.brand,'barcode',p.barcode,
      'price_cents',p.price_cents,'kind',p.kind,'stock_qty',case when p.track_stock then p.stock_qty end,'active',p.active,
      'created_at',p.created_at,'updated_at',p.updated_at)
      from public.store_products p where p_resource='produtos' and p.store_id=v_store and p.updated_at>=p_since and p.updated_at<v_until
      and (p_after_at is null or (p.updated_at,p.id)>(p_after_at,p_after_id))
      order by p.updated_at,p.id limit (p_limit+1))
    union all
    (select c.updated_at,c.id,jsonb_build_object('id',c.id,'cpf',c.cpf,'full_name',c.full_name,'phone',c.phone,
      'email',private.usable_customer_email(c.email),'archived',c.archived_at is not null,'created_at',c.created_at,'updated_at',c.updated_at)
      from public.customers c where p_resource='clientes' and c.store_id=v_store and c.updated_at>=p_since and c.updated_at<v_until
      and (p_after_at is null or (c.updated_at,c.id)>(p_after_at,p_after_id))
      order by c.updated_at,c.id limit (p_limit+1))
    union all
    (select coalesce(i.updated_at,i.created_at),i.id,jsonb_build_object('id',i.id,'sale_id',i.sale_id,'number',i.installment_number,
      'due_on',i.due_on,'amount_cents',i.amount_cents,'status',i.status,'paid_at',i.paid_at,
      'overdue',i.status not in ('paid','cancelled') and private.collection_effective_due_on(i.due_on)<(now() at time zone 'America/Sao_Paulo')::date,
      'boleto_url',i.boleto_url,'digitable_line',i.digitable_line,'created_at',i.created_at,'updated_at',coalesce(i.updated_at,i.created_at))
      from public.installments i where p_resource='parcelas' and i.store_id=v_store
      and coalesce(i.updated_at,i.created_at)>=p_since and coalesce(i.updated_at,i.created_at)<v_until
      and (p_after_at is null or (coalesce(i.updated_at,i.created_at),i.id)>(p_after_at,p_after_id))
      order by coalesce(i.updated_at,i.created_at),i.id limit (p_limit+1))
  ), page as materialized (
    select * from items order by changed_at,id limit p_limit
  )
  -- The cursor always points at the last item returned, so it can be stored and reused for the next synchronization.
  select jsonb_build_object('data',coalesce((select jsonb_agg(item order by changed_at,id) from page),'[]'::jsonb),
    'next_position',(select jsonb_build_object('id',id,'created_at',changed_at) from page order by changed_at desc,id desc limit 1),
    'has_more',(select count(*) from items)>p_limit)
    into v_result;
  return v_result;
end;
$$;
-- end function: public.list_store_api_changes

-- function: public.list_store_api_resources
CREATE OR REPLACE FUNCTION public.list_store_api_resources(p_key_id uuid, p_resource text, p_since timestamp with time zone, p_limit integer, p_before_at timestamp with time zone, p_before_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid; v_scope text; v_result jsonb;
begin
  v_scope:=case p_resource when 'vendas' then 'vendas:ler' when 'antecipacoes' then 'antecipacoes:ler' when 'produtos' then 'produtos:ler'
    when 'clientes' then 'clientes:ler' when 'parcelas' then 'parcelas:ler' end;
  if v_scope is null or p_since is null or not isfinite(p_since) or p_limit is null or p_limit not between 1 and 100
    or (p_before_at is null)<>(p_before_id is null) or (p_before_at is not null and (not isfinite(p_before_at) or p_before_at<p_since)) then
    raise exception 'invalid page' using errcode='22023';
  end if;
  v_store:=private.store_api_read_unit(p_key_id,v_scope);
  with items as materialized (
    (select s.created_at,s.id,jsonb_build_object('id',s.id,'status',s.status,'created_at',s.created_at,
      'sale_amount_cents',s.sale_amount_cents,'protocol',a.protocol) as item
      from public.sales s join public.applications a on a.store_id=s.store_id and a.id=s.application_id
      where p_resource='vendas' and s.store_id=v_store and s.created_at>=p_since
      and (p_before_at is null or (s.created_at,s.id)<(p_before_at,p_before_id))
      order by s.created_at desc,s.id desc limit (p_limit+1))
    union all
    (select p.created_at,p.id,jsonb_build_object('id',p.id,'sale_id',p.sale_id,'status',p.status,'created_at',p.created_at,
      'completed_at',p.completed_at,'amount_cents',p.amount_cents,'gross_cents',p.gross_cents,'commission_cents',p.commission_cents)
      from public.store_payouts p where p_resource='antecipacoes' and p.store_id=v_store and p.source='advance' and p.created_at>=p_since
      and (p_before_at is null or (p.created_at,p.id)<(p_before_at,p_before_id))
      order by p.created_at desc,p.id desc limit (p_limit+1))
    union all
    (select p.created_at,p.id,jsonb_build_object('id',p.id,'name',p.name,'sku',p.sku,'brand',p.brand,'barcode',p.barcode,
      'price_cents',p.price_cents,'kind',p.kind,'stock_qty',case when p.track_stock then p.stock_qty end,'active',p.active,
      'created_at',p.created_at,'updated_at',p.updated_at)
      from public.store_products p where p_resource='produtos' and p.store_id=v_store and p.created_at>=p_since
      and (p_before_at is null or (p.created_at,p.id)<(p_before_at,p_before_id))
      order by p.created_at desc,p.id desc limit (p_limit+1))
    union all
    (select c.created_at,c.id,jsonb_build_object('id',c.id,'cpf',c.cpf,'full_name',c.full_name,'phone',c.phone,
      'email',private.usable_customer_email(c.email),'created_at',c.created_at,'updated_at',c.updated_at)
      from public.customers c where p_resource='clientes' and c.store_id=v_store and c.archived_at is null and c.created_at>=p_since
      and (p_before_at is null or (c.created_at,c.id)<(p_before_at,p_before_id))
      order by c.created_at desc,c.id desc limit (p_limit+1))
    union all
    (select i.created_at,i.id,jsonb_build_object('id',i.id,'sale_id',i.sale_id,'number',i.installment_number,
      'due_on',i.due_on,'amount_cents',i.amount_cents,'status',i.status,'paid_at',i.paid_at,
      'overdue',i.status not in ('paid','cancelled') and private.collection_effective_due_on(i.due_on)<(now() at time zone 'America/Sao_Paulo')::date,
      'boleto_url',i.boleto_url,'digitable_line',i.digitable_line,'created_at',i.created_at)
      from public.installments i
      where p_resource='parcelas' and i.store_id=v_store and i.created_at>=p_since
      and (p_before_at is null or (i.created_at,i.id)<(p_before_at,p_before_id))
      order by i.created_at desc,i.id desc limit (p_limit+1))
  ), page as materialized (
    select * from items order by created_at desc,id desc limit p_limit
  )
  select jsonb_build_object('data',coalesce((select jsonb_agg(item order by created_at desc,id desc) from page),'[]'::jsonb),
    'next_position',case when (select count(*) from items)>p_limit then
      (select jsonb_build_object('id',id,'created_at',created_at) from page order by created_at,id limit 1) end)
    into v_result;
  return v_result;
end;
$$;
-- end function: public.list_store_api_resources

-- Both helpers run with caller privileges and existing RLS. The calendar only reads the
-- holidays already visible to authenticated users. The ledger also checks is_operator().
revoke all on function private.operator_receivable_rows(date,uuid,date,date,text) from public, anon, authenticated, service_role;
grant execute on function private.operator_receivable_rows(date,uuid,date,date,text) to authenticated;
grant execute on function private.collection_effective_due_on(date) to authenticated;

-- function: public.schedule_overdue_reminders
CREATE OR REPLACE FUNCTION public.schedule_overdue_reminders(p_pix boolean DEFAULT false) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_settings public.platform_settings;
  v_count integer;
  v_more integer;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  select * into v_settings from public.platform_settings where singleton;
  -- Only dates from today back to 2 days ago: changing the schedule never floods old debts.
  insert into public.notification_jobs (store_id, installment_id, channel, scheduled_on, reminder_kind, reminder_stage)
  select i.store_id, i.id, channel.value, step.on_date, step.kind, step.stage
  from public.installments as i
  cross join (values ('email'), ('whatsapp')) as channel(value)
  cross join lateral (
    select i.due_on - b as on_date, 'before_' || b as kind, null::smallint as stage
    from unnest(private.before_reminder_days(v_settings.reminder_days_before)) as b
    union all
    select private.collection_effective_due_on(i.due_on) + d, 'overdue_' || d, least(n, 3)::smallint from unnest(v_settings.overdue_reminder_days) with ordinality as steps(d, n)
  ) as step
  where i.status in ('issued', 'sent', 'overdue', 'scheduled')
    and (i.boleto_url is not null or coalesce(p_pix, false))
    and step.on_date between v_today - 2 and v_today
  on conflict do nothing;
  get diagnostics v_count = row_count;

  insert into public.notification_jobs (store_id, agreement_installment_id, channel, scheduled_on, reminder_kind, reminder_stage)
  select ai.store_id, ai.id, channel.value, step.on_date, step.kind, step.stage
  from public.agreement_installments as ai
  join public.agreements as ag on ag.id = ai.agreement_id and ag.status = 'active'
  cross join (values ('email'), ('whatsapp')) as channel(value)
  cross join lateral (
    select ai.due_on - b as on_date, 'before_' || b as kind, null::smallint as stage
    from unnest(private.before_reminder_days(v_settings.reminder_days_before)) as b
    union all
    select private.collection_effective_due_on(ai.due_on) + d, 'overdue_' || d, least(n, 3)::smallint from unnest(v_settings.overdue_reminder_days) with ordinality as steps(d, n)
  ) as step
  where ai.status = 'open'
    and (ai.boleto_url is not null or coalesce(p_pix, false))
    and step.on_date between v_today - 2 and v_today
  on conflict do nothing;
  get diagnostics v_more = row_count;
  return v_count + v_more;
end;
$$;
-- end function: public.schedule_overdue_reminders

-- function: public.claim_due_notification_jobs
CREATE OR REPLACE FUNCTION public.claim_due_notification_jobs(p_channels text[], p_limit integer DEFAULT 25, p_pix boolean DEFAULT false) RETURNS TABLE(job_id uuid, channel text, customer_email text, customer_phone text, customer_name text, due_on date, amount_cents bigint, boleto_url text, digitable_line text, protocol text, reminder_kind text, pay_token text, late_fee_bps integer, late_interest_monthly_bps integer, reminder_stage smallint)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_pix boolean := coalesce(p_pix,false); v_ids uuid[]; v_cpf text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if not private.automatic_collection_open(now()) then return; end if;
  if p_channels is null or cardinality(p_channels) = 0
    or exists(select 1 from unnest(p_channels) channels(value) where value not in ('email','whatsapp')) then
    raise exception 'invalid notification channels' using errcode = '22023'; end if;
  update public.notification_jobs set status = 'failed',last_error_code = 'delivery_result_unknown',updated_at = now()
    where status = 'sending' and updated_at < now() - interval '15 minutes';
  with candidates as (
    select j.id from public.notification_jobs j
    left join public.installments i on i.id = j.installment_id and i.store_id = j.store_id
    left join public.agreement_installments ai on ai.id = j.agreement_installment_id and ai.store_id = j.store_id
    left join public.agreements ag on ag.id = ai.agreement_id
    join public.sales sx on sx.id = coalesce(i.sale_id,ag.sale_id) and sx.store_id = j.store_id
    join public.applications ax on ax.id = sx.application_id and ax.store_id = sx.store_id
    join public.customers cx on cx.id = ax.customer_id and cx.store_id = ax.store_id
    where not private.contact_channel_blocked(cx.cpf, j.channel)
      -- A holiday can be registered after scheduling. Recheck before claiming existing notices.
      and (j.reminder_kind not like 'overdue%' or private.collection_effective_due_on(coalesce(i.due_on,ai.due_on)) < v_today)
      and j.status = 'scheduled' and j.scheduled_on <= v_today and j.channel = any(p_channels) and (
      (i.id is not null and i.status in ('issued','sent','overdue') and i.boleto_url is not null)
      or (ai.id is not null and ai.status = 'open' and ag.status = 'active' and ai.boleto_url is not null)
      or (v_pix and j.scheduled_on >= v_today - 2 and sx.status = 'active' and (
        (i.id is not null and i.status in ('scheduled','issued','sent','overdue') and i.boleto_url is null)
        or (ai.id is not null and ai.status = 'open' and ag.status = 'active' and ai.boleto_url is null))))
    order by j.scheduled_on,j.created_at limit least(greatest(coalesce(p_limit,25),1),100) for update of j skip locked
  ), claimed as (
    update public.notification_jobs j set status = 'sending',attempts = j.attempts + 1,updated_at = now()
      from candidates c where j.id = c.id returning j.id
  ) select array_agg(c.id) into v_ids from claimed c;
  for v_cpf in
    select distinct cu.cpf from public.notification_jobs j
    left join public.installments i on i.id = j.installment_id
    left join public.agreement_installments ai on ai.id = j.agreement_installment_id
    left join public.agreements ag on ag.id = ai.agreement_id
    join public.sales s on s.id = coalesce(i.sale_id,ag.sale_id) and s.store_id = j.store_id
    join public.applications a on a.id = s.application_id and a.store_id = s.store_id
    join public.customers cu on cu.id = a.customer_id and cu.store_id = a.store_id
    where j.id = any(v_ids) order by cu.cpf
  loop perform pg_advisory_xact_lock(hashtextextended(v_cpf,0)); end loop;
  -- A preference may have changed between nomination and the CPF lock.
  with blocked as (
    select j.id from public.notification_jobs j
    left join public.installments i on i.id = j.installment_id and i.store_id = j.store_id
    left join public.agreement_installments ai on ai.id = j.agreement_installment_id and ai.store_id = j.store_id
    left join public.agreements ag on ag.id = ai.agreement_id
    join public.sales s on s.id = coalesce(i.sale_id,ag.sale_id) and s.store_id = j.store_id
    join public.applications a on a.id = s.application_id and a.store_id = s.store_id
    join public.customers cu on cu.id = a.customer_id and cu.store_id = a.store_id
    where j.id = any(v_ids) and private.contact_channel_blocked(cu.cpf, j.channel)
  )
  update public.notification_jobs j set status = 'cancelled', last_error_code = 'contact_opted_out', updated_at = now()
  from blocked b where j.id = b.id;
  return query
    select j.id,j.channel,cu.email,cu.phone,cu.full_name,private.collection_effective_due_on(coalesce(i.due_on,ai.due_on)),coalesce(i.amount_cents,ai.amount_cents),
      coalesce(i.boleto_url,ai.boleto_url),coalesce(i.digitable_line,ai.digitable_line),a.protocol,j.reminder_kind,
      private.issue_payment_link(s.id,'reminder'),
      s.late_fee_bps,s.late_interest_monthly_bps,j.reminder_stage
    from public.notification_jobs j
    left join public.installments i on i.id = j.installment_id
    left join public.agreement_installments ai on ai.id = j.agreement_installment_id
    left join public.agreements ag on ag.id = ai.agreement_id
    join public.sales s on s.id = coalesce(i.sale_id,ag.sale_id) and s.store_id = j.store_id
    join public.applications a on a.id = s.application_id and a.store_id = s.store_id
    join public.customers cu on cu.id = a.customer_id and cu.store_id = a.store_id
    where j.id = any(v_ids) and j.status = 'sending';
end; $$;
-- end function: public.claim_due_notification_jobs
