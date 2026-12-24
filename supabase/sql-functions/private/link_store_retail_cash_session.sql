CREATE OR REPLACE FUNCTION private.link_store_retail_cash_session() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  new.cash_session_id:=null;
  new.cash_recorded_at:=null;
  if new.payment_method='cash' then
    perform private.store_cash_register_lock(new.store_id);
    select id into new.cash_session_id from public.store_cash_sessions where store_id=new.store_id and closed_at is null;
    if new.cash_session_id is not null then new.cash_recorded_at:=clock_timestamp(); end if;
  end if;
  return new;
end;
$$;
