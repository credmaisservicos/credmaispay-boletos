CREATE OR REPLACE FUNCTION private.guard_sale_cancellation() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_reason text;
  v_sale uuid;
begin
  if tg_table_name = 'sales' then
    if not (new.status = 'cancelled' and old.status is distinct from 'cancelled') then return new; end if;
    v_sale := new.id;
  else
    v_sale := new.sale_id;
  end if;
  v_reason := private.sale_cancel_blocker(v_sale);
  if v_reason is not null then
    raise exception 'sale_not_cancellable:%', v_reason using errcode = '22023';
  end if;
  return new;
end; $$;
