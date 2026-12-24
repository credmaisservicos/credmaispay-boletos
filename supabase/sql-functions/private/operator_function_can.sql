CREATE OR REPLACE FUNCTION private.operator_function_can(p_capability text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select (select private.mfa_satisfied()) and not (select public.store_access_terms_required())
    and exists(select 1 from public.user_memberships m where m.user_id=(select auth.uid()) and m.active and m.role='operator_function'
      and (p_capability,m.operator_function) in (
        ('collection_read','collection'),('record_collection_contact','collection'),
        ('support_read','support'),('reply_support_ticket','support'),
        ('audit_read','auditor'),('credit_document_read','auditor')
      ))
$$;
