-- New advances may be sent 24 hours after the contract is accepted and after the required entry is paid.
alter table public.store_payouts add column eligible_at timestamptz;

-- Preserve transfers already sent or claimed. Apply the wait to unsent advances with a recorded acceptance.
update public.store_payouts p
set eligible_at=greatest(c.accepted_at + interval '24 hours',p.created_at)
from public.sales s join public.sale_contracts c on c.sale_id=s.id
where p.sale_id=s.id and p.source='advance' and p.status in ('awaiting_approval','pending')
  and p.attempts=0 and p.batch_id is null and c.status='accepted' and c.accepted_at is not null;

create function private.store_payout_sendable(p_sale public.sales,p_payout public.store_payouts)
returns boolean language sql stable set search_path='' as $$
  select case
    when p_payout.source='advance' then
      p_sale.status in ('active','paid')
      and (coalesce(p_sale.entry_cents,0)=0 or p_sale.entry_status='paid')
      and coalesce(p_payout.eligible_at<=now(),true)
    else p_sale.status='active'
  end;
$$;

revoke all on function private.store_payout_sendable(public.sales,public.store_payouts) from public,anon,authenticated,service_role;


create or replace function private.create_sale_advance(p_sale_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare
  v public.sales;
  v_accepted_at timestamptz;
begin
  select * into v from public.sales where id = p_sale_id for update;
  if not found or v.payout_model <> 'advance' or v.status not in ('active', 'paid') then return; end if;
  if coalesce(v.entry_cents, 0) > 0 and v.entry_status is distinct from 'paid' then return; end if;
  select coalesce(c.accepted_at,now()) into v_accepted_at from public.sale_contracts c
  where c.sale_id=v.id and c.status='accepted';
  if not found then return; end if;
  if v.sale_amount_cents - v.commission_cents <= 0 then return; end if;
  insert into public.store_payouts (store_id, sale_id, source, amount_cents, gross_cents, commission_cents, status, eligible_at)
  values (v.store_id, v.id, 'advance', v.sale_amount_cents - v.commission_cents, v.sale_amount_cents, v.commission_cents, 'awaiting_approval', greatest(v_accepted_at + interval '24 hours', now()))
  on conflict do nothing;
  if found then
    insert into public.audit_events (store_id, application_id, event_type, details)
    values (v.store_id, v.application_id, 'payout.advance_created',
      jsonb_build_object('sale_id', v.id, 'amount_cents', v.sale_amount_cents - v.commission_cents, 'commission_cents', v.commission_cents));
  end if;
end $$;


create or replace function public.claim_store_payouts(p_limit integer default 10)
returns table (
  payout_id uuid, store_id uuid, amount_cents bigint, payout_method text, payout_destination text,
  payout_pix_key_type text, store_name text, protocol text, source text, installment_number integer, key_generation integer
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_candidate_payout_ids uuid[] := '{}';
  v_locked_sale_ids uuid[] := '{}';
  v_sale record;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;

  select coalesce(array_agg(c.id order by c.created_at, c.id), '{}'::uuid[])
  into v_candidate_payout_ids
  from (
    select p.id, p.created_at
    from public.store_payouts p
    join public.stores s on s.id = p.store_id
    join public.sales sa on sa.id = p.sale_id and private.store_payout_sendable(sa,p)
    where p.status = 'pending' and s.payout_method is not null and p.batch_id is null
    order by p.created_at, p.id
    limit least(greatest(coalesce(p_limit, 10), 1), 50)
  ) c;

  -- Lock every affected sale in one stable order before taking any payout row lock.
  for v_sale in
    select sa.id
    from public.sales sa
    where (
        sa.id in (select p.sale_id from public.store_payouts p where p.id = any(v_candidate_payout_ids))
        or exists (
          select 1 from public.store_payouts p
          join public.stores s on s.id = p.store_id
          where p.sale_id = sa.id and p.status = 'pending' and p.batch_id is null
            and s.payout_method is null and p.last_error_code is distinct from 'destination_missing'
        )
      )
    order by sa.id
    for update of sa skip locked
  loop
    v_locked_sale_ids := array_append(v_locked_sale_ids, v_sale.id);
  end loop;

  with missing as materialized (
    select p.id
    from public.store_payouts p
    join public.stores s on s.id = p.store_id
    where p.sale_id = any(v_locked_sale_ids) and p.status = 'pending'
      and s.payout_method is null and p.last_error_code is distinct from 'destination_missing'
    order by p.sale_id, p.id
    for update of p skip locked
  )
  update public.store_payouts p set last_error_code = 'destination_missing'
  where p.id in (select m.id from missing m);

  return query
  with claimed as materialized (
    select p.id
    from public.store_payouts p
    where p.id = any(v_candidate_payout_ids) and p.sale_id = any(v_locked_sale_ids)
      and p.status = 'pending' and p.batch_id is null
    order by p.created_at, p.id
    for update of p skip locked
  ), updated as (
    update public.store_payouts p
    set status = 'processing', attempts = p.attempts + 1, processing_started_at = now(), last_error_code = null
    from claimed c
    where p.id = c.id and p.status = 'pending' and p.batch_id is null
      and exists (select 1 from public.sales sa where sa.id = p.sale_id and private.store_payout_sendable(sa,p))
    returning p.*
  )
  select u.id, u.store_id, u.amount_cents, s.payout_method, s.payout_destination, s.payout_pix_key_type,
    s.name, a.protocol, u.source, i.installment_number, u.key_generation
  from updated u
  join public.stores s on s.id = u.store_id
  join public.sales sa on sa.id = u.sale_id
  join public.applications a on a.id = sa.application_id
  left join public.installments i on i.id = u.installment_id;
end;
$$;

create or replace function public.claim_store_payout_batches(p_limit integer default 10)
returns table (
  batch_id uuid, store_id uuid, amount_cents bigint, payout_method text, payout_destination text,
  payout_pix_key_type text, store_name text, payout_count integer, key_generation integer
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_settings public.platform_settings;
  v_limit integer := least(greatest(coalesce(p_limit, 10), 1), 50);
  v_claimed uuid[] := '{}';
  v_batch_ids uuid[] := '{}';
  v_batch uuid;
  v_locked_batch uuid;
  v_store uuid;
  v_ids uuid[];
  v_total bigint;
  v_count integer;
  v_updated integer;
  v_locked_sale_ids uuid[] := '{}';
  v_sale record;
  v_payout record;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('public.store_payout_batches'));
  select * into v_settings from public.platform_settings where singleton;

  select coalesce(array_agg(q.id order by q.created_at, q.id), '{}'::uuid[])
  into v_batch_ids
  from (
    select b.id, b.created_at
    from public.store_payout_batches b
    where b.status = 'pending'
      and not exists (
        select 1 from public.store_payouts p
        join public.sales sa on sa.id = p.sale_id
        where p.batch_id = b.id and p.status not in ('completed', 'cancelled') and not private.store_payout_sendable(sa,p)
      )
    order by b.created_at, b.id
    limit v_limit
  ) q;

  -- Lock all sales needed by retries, missing destinations, and new batches before locking payouts.
  for v_sale in
    select sa.id
    from public.sales sa
    where exists (
        select 1
        from public.store_payouts p
        join public.stores s on s.id = p.store_id
        where p.sale_id = sa.id
          and private.store_payout_sendable(sa,p)
          and (
            (p.batch_id = any(v_batch_ids) and p.status not in ('completed', 'cancelled'))
            or (
              p.status = 'pending' and p.batch_id is null and (
                (s.payout_method is null and p.last_error_code is distinct from 'destination_missing')
                or (
                  v_settings.payout_daily_batch and s.payout_method is not null
                  and not exists (
                    select 1 from public.store_payout_batches b
                    where b.store_id = p.store_id and b.batch_date = v_today and b.status <> 'failed'
                  )
                )
              )
            )
          )
      )
    order by sa.id
    for update of sa skip locked
  loop
    v_locked_sale_ids := array_append(v_locked_sale_ids, v_sale.id);
  end loop;

  foreach v_batch in array v_batch_ids loop
    exit when cardinality(v_claimed) >= v_limit;

    if exists (
      select 1 from public.store_payouts p
      where p.batch_id = v_batch and p.status not in ('completed', 'cancelled')
        and not (p.sale_id = any(v_locked_sale_ids))
    ) then
      continue;
    end if;

    select b.id into v_locked_batch
    from public.store_payout_batches b
    where b.id = v_batch and b.status = 'pending'
    for update of b skip locked;
    if not found then continue; end if;

    for v_payout in
      select p.id
      from public.store_payouts p
      where p.batch_id = v_batch and p.status not in ('completed', 'cancelled')
      order by p.sale_id, p.id
      for update of p
    loop
      null;
    end loop;

    if exists (
      select 1 from public.store_payouts p
      join public.sales sa on sa.id = p.sale_id
      where p.batch_id = v_batch and p.status not in ('completed', 'cancelled')
        and (not private.store_payout_sendable(sa,p) or not (sa.id = any(v_locked_sale_ids)))
    ) then
      continue;
    end if;

    update public.store_payout_batches
    set status = 'processing', attempts = attempts + 1, processing_started_at = now(), last_error_code = null
    where id = v_batch;
    update public.store_payouts set attempts = attempts + 1, processing_started_at = now()
    where batch_id = v_batch and status = 'pending';
    perform private.apply_payout_batch_status(v_batch);
    v_claimed := v_claimed || v_batch;
  end loop;

  with missing as materialized (
    select p.id
    from public.store_payouts p
    join public.stores s on s.id = p.store_id
    where p.sale_id = any(v_locked_sale_ids) and p.status = 'pending' and p.batch_id is null
      and s.payout_method is null and p.last_error_code is distinct from 'destination_missing'
    order by p.sale_id, p.id
    for update of p skip locked
  )
  update public.store_payouts p set last_error_code = 'destination_missing'
  where p.id in (select m.id from missing m);

  if v_settings.payout_daily_batch then
    for v_store in
      select p.store_id
      from public.store_payouts p
      join public.stores s on s.id = p.store_id
      join public.sales sa on sa.id=p.sale_id and private.store_payout_sendable(sa,p)
      where p.status = 'pending' and p.batch_id is null and s.payout_method is not null
        and p.sale_id = any(v_locked_sale_ids)
        and not exists (select 1 from public.store_payout_batches b where b.store_id = p.store_id and b.batch_date = v_today and b.status <> 'failed')
      group by p.store_id
      order by min(p.created_at), p.store_id
    loop
      exit when cardinality(v_claimed) >= v_limit;
      with locked as materialized (
        select p.id, p.sale_id, p.amount_cents
        from public.store_payouts p
        join public.sales sa on sa.id = p.sale_id and private.store_payout_sendable(sa,p)
        where p.store_id = v_store and p.status = 'pending' and p.batch_id is null
          and p.sale_id = any(v_locked_sale_ids)
        order by p.sale_id, p.id
        for update of p
      )
      select array_agg(l.id order by l.sale_id, l.id), sum(l.amount_cents)::bigint, count(*)::integer
      into v_ids, v_total, v_count from locked l;
      continue when v_ids is null or v_total < greatest(v_settings.payout_batch_min_cents, 1);

      insert into public.store_payout_batches (store_id, batch_date, amount_cents, payout_count, status, attempts, processing_started_at)
      values (v_store, v_today, v_total, v_count, 'processing', 1, now())
      returning id into v_batch;
      update public.store_payouts p
      set batch_id = v_batch, status = 'processing', attempts = attempts + 1, processing_started_at = now(), last_error_code = null
      where p.id = any(v_ids) and p.status = 'pending' and p.batch_id is null
        and exists (select 1 from public.sales sa where sa.id = p.sale_id and private.store_payout_sendable(sa,p));
      get diagnostics v_updated = row_count;
      if v_updated <> v_count then raise exception 'payout batch changed while grouping' using errcode = '40001'; end if;
      v_claimed := v_claimed || v_batch;
    end loop;
  end if;

  return query
  select b.id, b.store_id, b.amount_cents, s.payout_method, s.payout_destination, s.payout_pix_key_type,
    s.name, b.payout_count, b.key_generation
  from public.store_payout_batches b
  join public.stores s on s.id = b.store_id
  where b.id = any(v_claimed);
end;
$$;

create or replace function private.store_payout_statement_rows(p_query text,p_statuses text[],p_source text,p_from date,p_to date,
  p_basis text,p_late boolean,p_export boolean,p_at timestamptz,p_before_at timestamptz,p_before_id uuid)
returns table(id uuid,store_id uuid,sale_id uuid,source text,installment_id uuid,amount_cents bigint,gross_cents bigint,
  commission_cents bigint,status text,created_at timestamptz,completed_at timestamptz,expected_at timestamptz,is_late boolean,
  application_id uuid,customer_id uuid,customer_name text,protocol text,installment_number integer)
language plpgsql stable security invoker set search_path='' as $$
declare
  v_store uuid:=(select private.current_store_id());
  v_digits text:=regexp_replace(coalesce(p_query,''),'[^0-9]','','g');
  v_from timestamptz:=p_from::timestamp at time zone 'America/Sao_Paulo';
  v_to timestamptz:=(p_to+1)::timestamp at time zone 'America/Sao_Paulo';
begin
  if v_store is null or not (select private.store_can('repasses_ler')) or coalesce(public.store_billing_block(v_store),true)
    or (p_export and not (select private.store_can('financeiro_exportar'))) then raise exception 'payout scope required' using errcode='42501'; end if;
  if p_query is null or length(p_query)>100 or p_basis is null or p_basis not in ('geracao','credito') or p_late is null or p_export is null
    or p_at is null or not isfinite(p_at) or (p_before_at is null)<>(p_before_id is null) or not coalesce(isfinite(p_before_at),true)
    or (p_statuses is not null and (not (p_statuses<@array['awaiting_approval','pending','processing','failed','completed','cancelled']::text[]) or array_position(p_statuses,null) is not null))
    or p_source not in ('advance','entry','installment','agreement') or not coalesce(isfinite(p_from),true) or not coalesce(isfinite(p_to),true) or p_from>p_to then
    raise exception 'invalid payout statement filters' using errcode='22023';
  end if;
  return query
  select p.id,p.store_id,p.sale_id,p.source,p.installment_id,p.amount_cents,p.gross_cents,p.commission_cents,
    p.status,p.created_at,p.completed_at,x.expected,y.late,a.id,a.customer_id,c.full_name,a.protocol,i.installment_number
  from public.store_payouts p
  left join public.sales s on s.id=p.sale_id and s.store_id=p.store_id
  left join public.applications a on a.id=s.application_id and a.store_id=p.store_id
  left join public.customers c on c.id=a.customer_id and c.store_id=p.store_id
  left join public.installments i on i.id=p.installment_id and i.store_id=p.store_id
  cross join lateral (select coalesce(case when p.eligible_at is null then p.approved_at+interval '24 hours' when p.approved_at is not null then greatest(p.eligible_at,p.approved_at) end,p.eligible_at) as expected,
    case when p_basis='credito' then p.completed_at else p.created_at end as filtered_at) x
  cross join lateral (select coalesce(case when p.status='completed' then p.completed_at>x.expected
    when p.status in ('pending','processing','failed') then p_at>x.expected else false end,false) as late) y
  where p.store_id=v_store and p.created_at<=p_at and (p_before_at is null or (p.created_at,p.id)<(p_before_at,p_before_id))
    and (p_statuses is null or p.status=any(p_statuses)) and (p_source is null or p.source=p_source)
    and (p_basis='geracao' or (p.status='completed' and x.filtered_at is not null))
    and (v_from is null or x.filtered_at>=v_from) and (v_to is null or x.filtered_at<v_to)
    and (not p_late or y.late)
    and (p_query='' or strpos(lower(coalesce(c.full_name,'')),lower(p_query))>0 or strpos(lower(coalesce(a.protocol,'')),lower(p_query))>0
      or (length(v_digits)>=3 and strpos(coalesce(c.cpf,''),v_digits)>0));
end;
$$;

create or replace function public.store_payout_calendar(p_month date)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_from timestamptz;
  v_to timestamptz;
  v_result jsonb;
begin
  if v_store is null or not (select private.store_can('repasses_ler'))
    or coalesce(public.store_billing_block(v_store),true) then
    raise exception 'payout access required' using errcode = '42501';
  end if;
  if p_month is null or not isfinite(p_month) or extract(day from p_month)<>1
    or p_month not between date '0001-01-01' and date '9999-12-01' then
    raise exception 'invalid payout calendar month' using errcode = '22023';
  end if;
  v_from := p_month::timestamp at time zone 'America/Sao_Paulo';
  v_to := (p_month + interval '1 month') at time zone 'America/Sao_Paulo';

  with landed as (
    select (p.completed_at at time zone 'America/Sao_Paulo')::date as day, sum(p.amount_cents) as cents
    from public.store_payouts p
    where p.store_id=v_store and p.status='completed' and p.completed_at>=v_from and p.completed_at<v_to
    group by 1
  ), planning as (
    select p.sale_id,p.amount_cents,(p.created_at at time zone 'America/Sao_Paulo')::date as generated,
      (p.created_at at time zone 'America/Sao_Paulo')::date as day,'awaiting'::text as kind
    from public.store_payouts p
    where p.store_id=v_store and p.status='awaiting_approval' and p.created_at>=v_from and p.created_at<v_to
    union all
    select p.sale_id,p.amount_cents,(p.created_at at time zone 'America/Sao_Paulo')::date,
      (x.expected_at at time zone 'America/Sao_Paulo')::date,'expected'
    from public.store_payouts p
    cross join lateral (select case when p.eligible_at is null then p.approved_at+interval '24 hours' when p.approved_at is not null then greatest(p.eligible_at,p.approved_at) end as expected_at) x
    where p.store_id=v_store and p.status in ('pending','processing')
      and x.expected_at>=v_from and x.expected_at<v_to
  ), groups as (
    select p.day,p.kind,sum(p.amount_cents) as cents,count(*) as count,min(p.generated) as first_generated,
      max(p.generated) as last_generated,case when count(*)=1 then min(p.sale_id::text)::uuid end as sale_id
    from planning p group by p.day,p.kind
  )
  select jsonb_build_object(
    'landed',coalesce((select jsonb_agg(to_jsonb(l) order by l.day) from landed l),'[]'::jsonb),
    'planning',coalesce((select jsonb_agg((to_jsonb(g)-'sale_id') || jsonb_build_object('application_id',s.application_id) order by g.day,g.kind)
      from groups g left join public.sales s on s.store_id=v_store and s.id=g.sale_id),'[]'::jsonb),
    'undated_cents',coalesce((select sum(p.amount_cents) from public.store_payouts p
      where p.store_id=v_store and p.status in ('pending','processing') and p.approved_at is null
        and p.created_at>=v_from and p.created_at<v_to),0)
  ) into v_result;
  return v_result;
end;
$$;

create or replace function public.store_cash_forecast(p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_store uuid:=(select private.current_store_id());
  v_advances boolean:=(select private.store_can('repasses_ler'));
  v_fees boolean:=(select private.store_can('mensalidade_ler'));
  v_topups boolean:=(select private.store_can('consultas_recarregar'));
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_from timestamptz;
  v_to timestamptz;
begin
  if v_store is null or not (v_advances or v_fees or v_topups) or coalesce(public.store_billing_block(v_store),true) then
    raise exception 'cash forecast access required' using errcode='42501';
  end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_from<v_today or p_from>p_to or p_to>v_today+90 then
    raise exception 'invalid cash forecast period' using errcode='22023';
  end if;
  v_from:=p_from::timestamp at time zone 'America/Sao_Paulo';
  v_to:=(p_to+1)::timestamp at time zone 'America/Sao_Paulo';
  return (
    with open_advances as materialized (
      select case when status in ('pending','processing') and (case when eligible_at is null then approved_at+interval '24 hours' when approved_at is not null then greatest(eligible_at,approved_at) end)>=now()
        then (case when eligible_at is null then approved_at+interval '24 hours' when approved_at is not null then greatest(eligible_at,approved_at) end) end expected_at,amount_cents
      from public.store_payouts where v_advances and store_id=v_store and status in ('awaiting_approval','pending','processing','failed')
    ), open_fees as materialized (
      select due_on,amount_cents from public.store_fees where v_fees and store_id=v_store and status='open' and due_on<=p_to
    ), monthly_candidates as (
      -- The anniversary and eligibility are the same as generate_monthly_fees. Existing rows keep their exact value.
      select m.due_on,coalesce(s.monthly_fee_cents,t.monthly_fee_cents) cents,
        s.monthly_fee_cents is null and exists(select 1 from private.platform_tariff_releases r
          where r.applied_at is null and r.blocked_at is null and r.effective_on<=m.due_on
            and r.previous_values->'monthly_fee_cents' is distinct from r.next_values->'monthly_fee_cents') as uncertain
      from public.stores s cross join lateral (
        select (s.billing_start_on+make_interval(months=>k))::date as due_on from generate_series(0,600) as k
      ) m join private.platform_tariff_periods() t on t.period @> m.due_on
      where v_fees and s.id=v_store and s.active and m.due_on between p_from and p_to
        and (s.monthly_fee_since is null or m.due_on>=s.monthly_fee_since)
        and not exists(select 1 from public.store_fees f where f.store_id=s.id and f.kind='monthly' and f.reference_month=m.due_on)
    ), flows as (
      select (expected_at at time zone 'America/Sao_Paulo')::date as flow_day,amount_cents advances,0::bigint fees,0::bigint estimated,0::bigint topups,0 unknown_fees
      from open_advances where expected_at>=v_from and expected_at<v_to
      union all
      select due_on,0,amount_cents,0,0,0 from open_fees where due_on>=p_from
      union all
      select due_on,0,0,case when uncertain then 0 else cents end,0,case when uncertain then 1 else 0 end
      from monthly_candidates where uncertain or cents>0
      union all
      select (charge_expires_at at time zone 'America/Sao_Paulo')::date,0,0,0,amount_cents,0 from public.store_credit_topups
      where v_topups and store_id=v_store and status='open' and charge_id is not null and pix_copy_paste is not null
        and charge_expires_at>now() and charge_expires_at>=v_from and charge_expires_at<v_to
    ), daily as (
      select flow_day as "day",sum(advances) advances_cents,sum(fees) fees_cents,sum(estimated) estimated_cents,sum(topups) topups_cents,sum(unknown_fees) unknown_fees
      from flows group by flow_day
    ) select jsonb_build_object('can_advances',v_advances,'can_fees',v_fees,'can_topups',v_topups,
      'undated_advances_cents',case when v_advances then (select coalesce(sum(amount_cents),0) from open_advances where expected_at is null) end,
      'overdue_fees_cents',case when v_fees then (select coalesce(sum(amount_cents),0) from open_fees where due_on<v_today) end,
      'days',coalesce((select jsonb_agg(to_jsonb(d) order by d."day") from daily d),'[]'::jsonb))
  );
end;
$$;

create or replace function public.operator_treasury_horizons()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_since date:=(v_today-interval '6 months')::date;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance access required' using errcode='42501'; end if;
  return (
    with recorded as (
      select 'installment'::text kind,i.due_on,i.amount_cents,i.status,i.paid_at,i.paid_amount_cents,i.late_charges_cents
      from public.installments i join public.sales s on s.id=i.sale_id and s.store_id=i.store_id
      where s.status<>'cancelled' and i.status<>'cancelled' and i.due_on>=v_since and i.due_on<v_today and i.agreement_id is null
        and (i.written_off_at is null or (i.written_off_at at time zone 'America/Sao_Paulo')::date>i.due_on)
        and not exists(select 1 from private.asaas_installment_refunds r where r.installment_id=i.id)
      union all
      select 'agreement',i.due_on,i.amount_cents,i.status,i.paid_at,i.paid_amount_cents,i.late_charges_cents
      from public.agreement_installments i join public.agreements a on a.id=i.agreement_id and a.store_id=i.store_id
      join public.sales s on s.id=a.sale_id and s.store_id=a.store_id
      where s.status<>'cancelled' and a.status<>'cancelled' and i.status<>'cancelled' and i.due_on>=v_since and i.due_on<v_today
    ), history as materialized (
      select k.kind,count(r.kind) observed_count,coalesce(sum(r.amount_cents),0) observed_cents,
        coalesce(sum(least(r.amount_cents,r.paid_amount_cents-r.late_charges_cents)) filter (
          where r.status='paid' and (r.paid_at at time zone 'America/Sao_Paulo')::date<=r.due_on),0) on_time_cents
      from (values ('installment'),('agreement')) k(kind) left join recorded r on r.kind=k.kind
        and ((r.status='paid' and r.paid_at is not null and r.paid_amount_cents>0 and r.late_charges_cents between 0 and r.paid_amount_cents)
          or (r.status<>'paid' and r.paid_at is null and r.paid_amount_cents is null)) group by k.kind
    ), upcoming as materialized (
      select i.item_kind kind,i.due_on,i.amount_cents from private.operator_portfolio_items(array(select s.id from public.stores s)) i
      where i.due_on between v_today and v_today+30
    ), commitments as materialized (
      select p.amount_cents,case when p.status='pending' and (case when p.eligible_at is null then p.approved_at+interval '24 hours' when p.approved_at is not null then greatest(p.eligible_at,p.approved_at) end)>=now()
        then (((case when p.eligible_at is null then p.approved_at+interval '24 hours' when p.approved_at is not null then greatest(p.eligible_at,p.approved_at) end)) at time zone 'America/Sao_Paulo')::date end date_reference
      from public.store_payouts p where p.status in ('awaiting_approval','pending','processing','failed')
    ), horizons as (
      select h.days,v_today+h.days through_on,
        (select coalesce(sum(amount_cents),0) from commitments c where c.date_reference<=v_today+h.days) payouts_dated_cents,
        (select coalesce(sum(amount_cents),0) from commitments c where c.date_reference is null) payouts_undated_cents,
        (select coalesce(sum(amount_cents),0) from public.operator_expenses e
          where e.status='planned' and e.competence<=date_trunc('month',(v_today+h.days)::timestamp)::date) expenses_undated_cents,
        f.scheduled_cents,f.estimated_cents
      from (values (7),(30)) h(days)
      cross join lateral (
        select sum(b.scheduled_cents) scheduled_cents,
          case when sum(b.observed_cents)>0 and count(*) filter(where b.scheduled_cents>0 and b.observed_cents=0)=0
            then round(sum(case when b.scheduled_cents=0 then 0 else b.scheduled_cents*b.on_time_cents/nullif(b.observed_cents,0) end))::bigint end estimated_cents
        from (select r.*,(select coalesce(sum(u.amount_cents),0) from upcoming u where u.kind=r.kind and u.due_on<=v_today+h.days) scheduled_cents
          from history r) b
      ) f
    ) select jsonb_build_object('as_of',v_today,'history_from',v_since,'history_to',v_today-1,
      'history',(select jsonb_agg(to_jsonb(r) order by r.kind desc) from history r),
      'horizons',(select jsonb_agg(to_jsonb(h) order by h.days) from horizons h))
  );
end;
$$;
