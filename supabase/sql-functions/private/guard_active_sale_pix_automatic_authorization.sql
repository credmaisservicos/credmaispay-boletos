CREATE OR REPLACE FUNCTION private.guard_active_sale_pix_automatic_authorization() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_status text; v_cancellation_pending_at timestamptz;
begin
  if new.status not in ('created','active') then return new; end if;
  select status,cancellation_pending_at into v_status,v_cancellation_pending_at from public.sales where id=new.sale_id for update;
  if not found or v_status is distinct from 'active' or v_cancellation_pending_at>now()-interval '10 minutes' then
    raise exception 'sale is not accepting Pix Automatic authorizations' using errcode='22023';
  end if;
  if not private.sale_contract_payment_allowed(new.sale_id) then
    raise exception 'sale contract acceptance required' using errcode='22023';
  end if;
  return new;
end; $$;
