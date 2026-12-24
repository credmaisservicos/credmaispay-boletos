CREATE OR REPLACE FUNCTION private.bind_contract_identity_verification() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not new.identity_required or new.status <> 'accepted' then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status = 'accepted' then
    new.identity_verification_id := old.identity_verification_id;
    return new;
  end if;
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'contract identity required' using errcode = 'P0I01';
  end if;

  select evidence.id into new.identity_verification_id
  from private.contract_identity_verifications evidence
  join public.sales sale on sale.id = evidence.sale_id
  join public.applications application on application.id = sale.application_id
  join public.customers signer on signer.id = application.customer_id and signer.id = evidence.signer_id
  where evidence.sale_id = new.sale_id
    and evidence.context_sha256 = current_setting('app.contract_identity_context', true)
    and (evidence.valid_until is null or evidence.valid_until > now())
    and evidence.template_version = new.template_version
    and evidence.body_sha256 = new.body_sha256
    and evidence.consented_at >= new.created_at
    and evidence.verified_at <= new.accepted_at
    and evidence.signer_binding = extensions.hmac(
      convert_to(case when sale.buyer_company is null then signer.cpf else sale.buyer_company->>'representative_cpf' end, 'UTF8'),
      evidence.signer_nonce, 'sha256'
    )
  order by evidence.verified_at desc, evidence.id
  limit 1;

  if new.identity_verification_id is null then
    raise exception 'contract identity required' using errcode = 'P0I01';
  end if;
  return new;
end;
$$;
