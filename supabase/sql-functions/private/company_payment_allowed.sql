CREATE OR REPLACE FUNCTION private.company_payment_allowed(p_sale_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.sale_contract_payment_allowed(p_sale_id)
    and exists (
      select 1 from public.sale_contracts c join public.sales s on s.id = c.sale_id
      where c.sale_id = p_sale_id and c.store_id = s.store_id
        and c.status = 'accepted' and c.accepted_sha256 = c.body_sha256
        and c.accepted_pdf_sha256 is not null and c.accepted_pdf_path is not null
        and c.accepted_channel is not null
        and lower(regexp_replace(trim(c.accepted_name), '\s+', ' ', 'g')) =
            lower(regexp_replace(trim(s.buyer_company->>'representative_name'), '\s+', ' ', 'g'))
    );
$$;
