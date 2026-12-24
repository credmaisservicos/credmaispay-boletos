CREATE OR REPLACE FUNCTION public.public_legal_info() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object('legal_name',nullif(beneficiary_legal_name,''),'cnpj',nullif(beneficiary_cnpj,''),
    'address',nullif(beneficiary_address,''),'phone',nullif(support_phone,''),'email',nullif(support_email,''))
  from public.platform_settings where singleton;
$$;
