CREATE OR REPLACE FUNCTION private.serialize_customer_session_creation() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.cpf,0));
  return new;
end; $$;
