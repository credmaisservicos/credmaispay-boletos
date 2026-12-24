CREATE OR REPLACE FUNCTION private.install_store_terms_offers() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if not private.store_terms_release_ready(new.id) then
    raise exception 'terms release is not ready for every pilot store' using errcode='55000';
  end if;
  insert into public.store_terms_offers(store_id,document_id,representative_id,rendered_body,commercial_annex,acceptance_text,
    representative_name,representative_cpf_masked,representative_role,authority_verified_by,authority_verified_at,authority_proof_id)
  select p.store_id,d.id,p.representative_id,p.rendered_body,p.commercial_annex,r.acceptance_text,p.representative_name,p.representative_cpf_masked,
    'Representante legal',p.reviewed_by,p.reviewed_at,p.representation_id
  from private.ready_store_terms_units(new.id) p
  join public.store_terms_documents d on d.kind=p.document_kind and d.version=new.version
  join private.store_terms_release_units r on r.publication_id=new.id and r.store_id=p.store_id;
  return new;
end;
$$;
