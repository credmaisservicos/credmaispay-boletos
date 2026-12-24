CREATE OR REPLACE FUNCTION public.store_fee_block_warning() RETURNS TABLE(fee_id uuid, amount_cents bigint, block_on date, pix_copy_paste text, charge_expires_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare
  v_store uuid := (select private.current_store_id());
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_store is null then return; end if;
  return query
  select x.id, x.amount_cents, x.block_on, case when x.charge_expires_at > now() then x.pix_copy_paste end, x.charge_expires_at
  from (
    select f.id, f.amount_cents, f.pix_copy_paste, f.charge_expires_at,
           greatest(f.due_on, (f.created_at at time zone 'America/Sao_Paulo')::date) + s.setup_block_days + 1 as block_on
    from public.store_fees f cross join public.platform_settings s
    where s.singleton and f.store_id = v_store and f.kind = 'setup' and f.status = 'open'
  ) x
  where x.block_on - v_today between 1 and 5
    and not exists (select 1 from public.store_controls c where c.store_id = v_store and c.unblocked_until >= x.block_on)
  order by x.block_on
  limit 1;
end;
$$;
