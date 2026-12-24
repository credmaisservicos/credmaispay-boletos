CREATE OR REPLACE FUNCTION public.set_store_credit_alert(p_cents bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null or not ((select private.store_can('financeiro')) or (select private.store_can('vender'))) then
    raise exception 'store access required' using errcode = '42501';
  end if;
  if p_cents is null or p_cents not between 0 and 1000000 then raise exception 'invalid threshold' using errcode = '22023'; end if;
  insert into public.store_credit_balances (store_id, low_balance_cents) values (v_store, p_cents)
  on conflict (store_id) do update set low_balance_cents = excluded.low_balance_cents, updated_at = now();
end;
$$;
