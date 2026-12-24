CREATE OR REPLACE FUNCTION private.block_payout_during_sale_cancellation() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_pending timestamptz;
begin
  if new.status <> 'processing' or old.status = 'processing' then return new; end if;
  select cancellation_pending_at into v_pending from public.sales where id = new.sale_id for update;
  if v_pending > now() - interval '10 minutes' then raise exception 'sale cancellation in progress' using errcode = '55P03'; end if;
  return new;
end;
$$;
