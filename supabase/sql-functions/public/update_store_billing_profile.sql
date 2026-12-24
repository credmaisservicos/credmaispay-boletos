CREATE OR REPLACE FUNCTION public.update_store_billing_profile(p_legal_name text, p_cnpj text, p_phone text, p_email text, p_postal_code text, p_address_line text, p_address_number text, p_address_complement text, p_neighborhood text, p_city text, p_state text, p_logo_path text) RETURNS void
    LANGUAGE sql
    SET search_path TO ''
    AS $$
  select public.update_store_contacts(p_phone, p_email);
$$;
