CREATE OR REPLACE FUNCTION public.contract_identity_portal_state(p_token text, p_identity_challenge text) RETURNS text
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_contract public.sale_contracts; v_link_id uuid; v_context text; v_state text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return 'closed'; end if;
  select l.id into v_link_id
  from public.customer_portal_links l join public.sales s on s.id = l.sale_id and s.status = 'active'
  where l.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and l.revoked_at is null and l.expires_at > now();
  if not found then return 'closed'; end if;
  select sc.* into v_contract from public.sale_contracts sc join public.customer_portal_links l on l.sale_id = sc.sale_id
  where l.id = v_link_id and sc.status = 'pending';
  if not found or not v_contract.identity_required then return 'closed'; end if;

  v_context := private.contract_identity_context('portal', p_token, p_identity_challenge);
  select case
      when e.verified_at is not null and e.valid_until > now() then 'ready'
      when e.review_state = 'pending' and e.valid_until > now() then 'pending_review'
      else 'retry' end
    into v_state
  from private.contract_identity_verifications e
  join public.sales s on s.id = e.sale_id
  join public.applications a on a.id = s.application_id
  join public.customers c on c.id = a.customer_id and c.id = e.signer_id
  where e.sale_id = v_contract.sale_id and e.portal_link_id = v_link_id and e.context_sha256 = v_context
    and e.template_version = v_contract.template_version and e.body_sha256 = v_contract.body_sha256
    and e.consented_at >= v_contract.created_at
    and e.signer_binding = extensions.hmac(convert_to(
      case when s.buyer_company is null then c.cpf else s.buyer_company->>'representative_cpf' end, 'UTF8'
    ), e.signer_nonce, 'sha256')
  order by e.consented_at desc, e.id limit 1;
  return coalesce(v_state, 'collect');
end;
$_$;
