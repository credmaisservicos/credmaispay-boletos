-- Repair the alias in both queues' missing-destination UPDATE. Keep the sale-first locking and grants.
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
  v_active_sale_ids uuid[] := '{}';
  v_sale record;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;

  select coalesce(array_agg(c.id order by c.created_at, c.id), '{}'::uuid[])
  into v_candidate_payout_ids
  from (
    select p.id, p.created_at
    from public.store_payouts p
    join public.stores s on s.id = p.store_id
    join public.sales sa on sa.id = p.sale_id and sa.status = 'active'
    where p.status = 'pending' and s.payout_method is not null and p.batch_id is null
    order by p.created_at, p.id
    limit least(greatest(coalesce(p_limit, 10), 1), 50)
  ) c;

  -- Lock every affected sale in one stable order before taking any payout row lock.
  for v_sale in
    select sa.id, sa.status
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
    if v_sale.status = 'active' then
      v_active_sale_ids := array_append(v_active_sale_ids, v_sale.id);
    end if;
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
    where p.id = any(v_candidate_payout_ids) and p.sale_id = any(v_active_sale_ids)
      and p.status = 'pending' and p.batch_id is null
    order by p.created_at, p.id
    for update of p skip locked
  ), updated as (
    update public.store_payouts p
    set status = 'processing', attempts = p.attempts + 1, processing_started_at = now(), last_error_code = null
    from claimed c
    where p.id = c.id and p.status = 'pending' and p.batch_id is null
      and exists (select 1 from public.sales sa where sa.id = p.sale_id and sa.status = 'active')
    returning p.*
  )
  select u.id, u.store_id, u.amount_cents, s.payout_method, s.payout_destination, s.payout_pix_key_type,
    s.name, a.protocol, u.source, i.installment_number, u.key_generation
  from updated u
  join public.stores s on s.id = u.store_id
  join public.sales sa on sa.id = u.sale_id and sa.status = 'active'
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
  v_active_sale_ids uuid[] := '{}';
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
        where p.batch_id = b.id and p.status not in ('completed', 'cancelled') and sa.status <> 'active'
      )
    order by b.created_at, b.id
    limit v_limit
  ) q;

  -- Lock all sales needed by retries, missing destinations, and new batches before locking payouts.
  for v_sale in
    select sa.id, sa.status
    from public.sales sa
    where exists (
        select 1
        from public.store_payouts p
        join public.stores s on s.id = p.store_id
        where p.sale_id = sa.id
          and (
            (p.batch_id = any(v_batch_ids) and p.status not in ('completed', 'cancelled'))
            or (
              p.status = 'pending' and p.batch_id is null and (
                (s.payout_method is null and p.last_error_code is distinct from 'destination_missing')
                or (
                  sa.status = 'active' and v_settings.payout_daily_batch and s.payout_method is not null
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
    if v_sale.status = 'active' then
      v_active_sale_ids := array_append(v_active_sale_ids, v_sale.id);
    end if;
  end loop;

  foreach v_batch in array v_batch_ids loop
    exit when cardinality(v_claimed) >= v_limit;

    if exists (
      select 1 from public.store_payouts p
      where p.batch_id = v_batch and p.status not in ('completed', 'cancelled')
        and not (p.sale_id = any(v_active_sale_ids))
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
        and (sa.status <> 'active' or not (sa.id = any(v_active_sale_ids)))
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
      where p.status = 'pending' and p.batch_id is null and s.payout_method is not null
        and p.sale_id = any(v_active_sale_ids)
        and not exists (select 1 from public.store_payout_batches b where b.store_id = p.store_id and b.batch_date = v_today and b.status <> 'failed')
      group by p.store_id
      order by min(p.created_at), p.store_id
    loop
      exit when cardinality(v_claimed) >= v_limit;
      with locked as materialized (
        select p.id, p.sale_id, p.amount_cents
        from public.store_payouts p
        join public.sales sa on sa.id = p.sale_id and sa.status = 'active'
        where p.store_id = v_store and p.status = 'pending' and p.batch_id is null
          and p.sale_id = any(v_active_sale_ids)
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
        and exists (select 1 from public.sales sa where sa.id = p.sale_id and sa.status = 'active');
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
