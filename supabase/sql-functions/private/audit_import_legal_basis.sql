CREATE OR REPLACE FUNCTION private.audit_import_legal_basis() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(new.store_id,new.created_by,'import.legal_basis_confirmed',jsonb_build_object(
    'job_id',new.id,'kind',new.kind,'origin',new.origin,'legal_basis_code',new.legal_basis_code,'confirmed_at',new.legal_basis_confirmed_at));
  return null;
end;
$$;
