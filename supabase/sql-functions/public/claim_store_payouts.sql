CREATE OR REPLACE FUNCTION public.claim_store_payouts(p_limit integer DEFAULT 10) RETURNS TABLE(payout_id uuid, store_id uuid, amount_cents bigint, payout_method text, payout_destination text, payout_pix_key_type text, store_name text, protocol text, source text, installment_number integer, key_generation integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
