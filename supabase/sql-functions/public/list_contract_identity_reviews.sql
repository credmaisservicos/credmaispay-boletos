CREATE OR REPLACE FUNCTION public.list_contract_identity_reviews() RETURNS TABLE(id uuid, signer_name text, signer_cpf text, document_type text, has_back boolean, consented_at timestamp with time zone, store_name text, document_ocr_available boolean, valid_until timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('credit')) then raise exception 'access denied' using errcode = '42501'; end if;
  return query select r.id, r.signer_name, r.signer_cpf, r.document_type, r.has_back, r.consented_at, st.name,
    e.consent_version=2 and e.document_ocr_reserved_at is null, e.valid_until
  from private.active_contract_identity_reviews() r join public.stores st on st.id = r.store_id
  join private.contract_identity_verifications e on e.id = r.id
  order by e.valid_until, r.consented_at, r.id limit 100;
end;
$$;
