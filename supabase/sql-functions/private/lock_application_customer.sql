CREATE OR REPLACE FUNCTION private.lock_application_customer() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.customer_id is distinct from old.customer_id and old.submitted_at is not null then
    raise exception 'the customer of a submitted request cannot change' using errcode = '55000';
  end if;
  return new;
end;
$$;
