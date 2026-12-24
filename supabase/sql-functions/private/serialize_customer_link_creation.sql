CREATE OR REPLACE FUNCTION private.serialize_customer_link_creation() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text;
begin
  select c.cpf into v_cpf from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where s.id = new.sale_id;
  if v_cpf is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_cpf,0));
  return new;
end; $$;
