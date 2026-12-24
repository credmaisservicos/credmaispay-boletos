CREATE OR REPLACE FUNCTION private.active_contract_identity_reviews() RETURNS TABLE(id uuid, sale_id uuid, store_id uuid, application_id uuid, signer_name text, signer_cpf text, document_type text, has_back boolean, consented_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select e.id,s.id,s.store_id,s.application_id,coalesce(s.buyer_company->>'representative_name',c.full_name),
    case when s.buyer_company is null then c.cpf else s.buyer_company->>'representative_cpf' end,
    e.document_type,e.document_back_sha256 is not null,e.consented_at
  from private.contract_identity_verifications e
  left join public.customer_portal_links l on l.id=e.portal_link_id and l.sale_id=e.sale_id
  join public.sales s on s.id=e.sale_id and s.status='active'
  join public.sale_contracts sc on sc.sale_id=s.id and sc.status='pending' and sc.identity_required
    and sc.template_version=e.template_version and sc.body_sha256=e.body_sha256 and sc.created_at<=e.consented_at
  join public.applications a on a.id=s.application_id
  join public.customers c on c.id=a.customer_id and c.id=e.signer_id
  where e.review_state='pending' and e.valid_until>now()
    and ((e.portal_link_id is null and e.context_sha256 is not null) or
      (l.id is not null and l.revoked_at is null and l.expires_at>now()))
    and e.signer_binding=extensions.hmac(convert_to(
      case when s.buyer_company is null then c.cpf else s.buyer_company->>'representative_cpf' end,'UTF8'),e.signer_nonce,'sha256');
$$;
