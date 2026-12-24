CREATE OR REPLACE FUNCTION private.anonymize_customer_contact_history() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.full_name = 'Titular anonimizado' and old.full_name is distinct from new.full_name and new.phone = '' and new.email = '' then
    delete from public.customer_verified_contacts where cpf = new.cpf;
    update public.customer_contact_changes set old_contacts = '[]',new_value = '[anonimizado]',channel = coalesce(channel,'phone'),
      code_hash = repeat('0',64),old_code_hash = null,recovery_token_hash = null,
      session_hash = case when actor_id is null then repeat('0',64) else null end,
      reason = case when actor_id is not null then '[anonimizado]' end,evidence_reference = case when actor_id is not null then '[anonimizado]' end,
      status = case when status = 'verified' then 'verified' else 'cancelled' end,expires_at = now(),finished_at = coalesce(finished_at,now()) where cpf = new.cpf;
  end if;
  return new;
end; $$;
