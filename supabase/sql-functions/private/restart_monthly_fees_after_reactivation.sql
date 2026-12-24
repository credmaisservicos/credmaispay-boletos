CREATE OR REPLACE FUNCTION private.restart_monthly_fees_after_reactivation() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  new.monthly_fee_since:=greatest(new.monthly_fee_since,(now() at time zone 'America/Sao_Paulo')::date);
  return new;
end;
$$;
