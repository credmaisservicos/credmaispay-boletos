-- The AI opinion now reads the application documents and compares them with the form (owner decision, 2026-11-04).
-- The AI may only approve when it checked the documents and found them consistent; refusals stay with a person.

alter table public.application_ai_reviews
  add column documents_ok boolean not null default false,
  add column document_findings jsonb not null default '[]'::jsonb;

-- An "approve" opinion is valid only with the documents checked and consistent, so the existing automatic
-- approval (which requires an "approve" opinion) never runs on unchecked documents.
alter table public.application_ai_reviews
  add constraint ai_approve_requires_documents check (recommendation <> 'approve' or documents_ok);

-- Identity data the AI compares with the documents. Server (service role) only, like ai_review_input.
create function public.ai_review_identity(p_application_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'full_name', c.full_name,
      'cpf', c.cpf,
      'birth_date', c.birth_date,
      'address', jsonb_build_object(
        'postal_code', c.postal_code, 'street', c.address_line, 'number', c.address_number,
        'complement', c.address_complement, 'neighborhood', c.neighborhood, 'city', c.city, 'state', c.state),
      'occupation', c.occupation,
      'monthly_income_cents', c.monthly_income_cents)
    from public.applications a
    join public.customers c on c.id = a.customer_id
    where a.id = p_application_id
  );
end;
$$;

revoke all on function public.ai_review_identity(uuid) from public, anon, authenticated;
grant execute on function public.ai_review_identity(uuid) to service_role;
