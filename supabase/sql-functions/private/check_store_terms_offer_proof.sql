CREATE OR REPLACE FUNCTION private.check_store_terms_offer_proof() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if not exists(select 1 from public.store_terms_representation p where p.id=new.authority_proof_id and p.store_id=new.store_id
    and p.representative_id=new.representative_id and p.status='approved' and p.reviewed_by=new.authority_verified_by
    and p.reviewed_at=new.authority_verified_at) then
    raise exception 'verified proof of authority required' using errcode='55000';
  end if;
  return new;
end;
$$;
