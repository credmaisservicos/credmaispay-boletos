CREATE OR REPLACE FUNCTION private.crm_contact_locked(p_cpf text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists(select 1 from public.applications a join public.customers c on c.id = a.customer_id where c.cpf = p_cpf and a.submitted_at is not null)
    or exists(select 1 from public.customer_sessions s where s.cpf = p_cpf)
    or exists(select 1 from public.customer_verified_contacts c where c.cpf = p_cpf)
    or exists(select 1 from public.customer_contact_changes c where c.cpf = p_cpf and c.status in ('authorized','active') and c.expires_at > now());
$$;
