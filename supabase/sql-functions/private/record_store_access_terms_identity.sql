CREATE OR REPLACE FUNCTION private.record_store_access_terms_identity() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  insert into private.store_access_terms_identity(publication_id,creditor_name,support_email)
  select new.id,btrim(beneficiary_legal_name),btrim(support_email) from public.platform_settings where singleton;
  return new;
end;
$$;
