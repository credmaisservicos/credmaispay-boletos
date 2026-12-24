CREATE OR REPLACE FUNCTION private.purge_customer_notices() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  delete from public.customer_notices where cpf = new.cpf;
  delete from public.customer_login_links where cpf = new.cpf;
  return new;
end; $$;
