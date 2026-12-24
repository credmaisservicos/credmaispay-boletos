CREATE OR REPLACE FUNCTION public.claim_store_fee_warnings() RETURNS TABLE(fee_id uuid, store_id uuid, store_name text, amount_cents bigint, block_on date, days_before integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  return query
  with due as (
    select f.id, f.store_id, f.amount_cents,
           greatest(f.due_on, (f.created_at at time zone 'America/Sao_Paulo')::date) + s.setup_block_days + 1 as block_on
    from public.store_fees f
    cross join public.platform_settings s
    join public.stores st on st.id = f.store_id
    where s.singleton and f.kind = 'setup' and f.status = 'open' and st.active
  ), inserted as (
    insert into public.store_fee_warnings (fee_id, days_before, store_id, block_on)
    select d.id, (d.block_on - v_today)::smallint, d.store_id, d.block_on
    from due d
    where d.block_on - v_today in (1, 5)
      and not exists (select 1 from public.store_controls c where c.store_id = d.store_id and c.unblocked_until >= d.block_on)
    on conflict do nothing
    returning fee_id, days_before, store_id, block_on
  ), notified as (
    insert into public.user_notifications (user_id, store_id, event_type, href, details)
    select p.user_id, i.store_id, 'fee.block_warning', '/loja/mensalidade',
      jsonb_build_object('block_on', i.block_on, 'days', i.days_before, 'amount_cents', f.amount_cents)
    from inserted i
    join public.store_fees f on f.id = i.fee_id
    cross join lateral private.unit_people(i.store_id, array['store_admin']) p
    returning 1
  )
  select i.fee_id, i.store_id, st.name, f.amount_cents, i.block_on, i.days_before::integer
  from inserted i
  join public.store_fees f on f.id = i.fee_id
  join public.stores st on st.id = i.store_id;
end;
$$;
