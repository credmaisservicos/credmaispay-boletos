-- Opt-in acceptance boundary for a future verified RG/CNH and selfie flow.
-- The registry has no application writer until capture, provider and review are homologated.
create table private.contract_identity_verifications (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sale_contracts(sale_id) on delete cascade,
  template_version integer not null check (template_version > 0),
  body_sha256 text not null check (body_sha256 ~ '^[0-9a-f]{64}$'),
  signer_id uuid not null,
  signer_nonce bytea not null check (octet_length(signer_nonce) = 32),
  signer_binding bytea not null check (octet_length(signer_binding) = 32),
  document_type text not null check (document_type in ('rg', 'cnh')),
  document_sha256 text not null check (document_sha256 ~ '^[0-9a-f]{64}$'),
  selfie_sha256 text not null check (selfie_sha256 ~ '^[0-9a-f]{64}$' and selfie_sha256 <> document_sha256),
  consent_version integer not null check (consent_version > 0),
  consented_at timestamptz not null,
  verified_at timestamptz not null check (verified_at >= consented_at)
);

create index contract_identity_verifications_sale_version
  on private.contract_identity_verifications (sale_id, template_version, body_sha256, verified_at desc);

alter table private.contract_identity_verifications enable row level security;
revoke all on private.contract_identity_verifications from public, anon, authenticated, service_role;
create policy contract_identity_verifications_internal_only on private.contract_identity_verifications
  as restrictive for all to public using (false) with check (false);

alter table public.sale_contracts
  add column identity_required boolean not null default false,
  add column identity_verification_id uuid references private.contract_identity_verifications(id),
  add constraint sale_contracts_identity_evidence check (
    (identity_verification_id is not null) = (identity_required and status = 'accepted')
  );

create index sale_contracts_identity_verification_idx on public.sale_contracts (identity_verification_id)
  where identity_verification_id is not null;

create function private.bind_contract_identity_verification()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not new.identity_required or new.status <> 'accepted' then
    return new;
  end if;

  select evidence.id into new.identity_verification_id
  from private.contract_identity_verifications evidence
  join public.sales sale on sale.id = evidence.sale_id
  join public.applications application on application.id = sale.application_id
  join public.customers signer on signer.id = application.customer_id and signer.id = evidence.signer_id
  where evidence.sale_id = new.sale_id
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

revoke all on function private.bind_contract_identity_verification() from public, anon, authenticated, service_role;
create trigger sale_contracts_bind_identity_verification
  before insert or update of status on public.sale_contracts
  for each row execute function private.bind_contract_identity_verification();
