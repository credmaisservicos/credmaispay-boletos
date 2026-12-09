-- Identity evidence is part of the customer/application record. Keep the files
-- private, immutable from the browser, and linked to each capture attempt.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('identity-evidence', 'identity-evidence', false, 15728640, array['image/jpeg', 'image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

alter table public.application_identity_checks
  add constraint application_identity_checks_scope_unique unique (id, application_id, store_id);

create table public.application_identity_artifacts (
  id uuid primary key default gen_random_uuid(),
  check_id uuid not null,
  application_id uuid not null,
  store_id uuid not null references public.stores(id),
  document_id uuid references public.application_documents(id) on delete set null,
  attempt integer not null check (attempt >= 1),
  artifact text not null check (artifact in ('document', 'frame-0', 'frame-1', 'frame-2', 'frame-3')),
  object_path text not null unique,
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png')),
  file_size_bytes bigint not null check (file_size_bytes between 1 and 15728640),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  constraint identity_artifacts_check_scope foreign key (check_id, application_id, store_id)
    references public.application_identity_checks(id, application_id, store_id) on delete cascade,
  constraint identity_artifacts_unique_attempt unique (check_id, attempt, artifact),
  constraint identity_artifacts_path_scope check (
    object_path ~ ('^' || store_id::text || '/' || application_id::text || '/' || check_id::text
      || '/[0-9]+/(document|frame-[0-3])$')
  )
);
create index identity_artifacts_application_idx on public.application_identity_artifacts (application_id, created_at desc);
create index identity_artifacts_check_attempt_idx on public.application_identity_artifacts (check_id, attempt);
create index identity_artifacts_store_idx on public.application_identity_artifacts (store_id);
create index identity_artifacts_document_idx on public.application_identity_artifacts (document_id);
alter table public.application_identity_artifacts enable row level security;
revoke all on public.application_identity_artifacts from anon, authenticated;
grant select on public.application_identity_artifacts to authenticated;
create policy application_identity_artifacts_operator_read on public.application_identity_artifacts
  for select to authenticated using ((select private.operator_can('credit')));

-- Historical evidence remains accessible to authorized credit operators after
-- the review queue is closed. The URL is still signed for one minute by the app.
create or replace function public.open_contract_identity_review_artifact(p_id uuid, p_artifact text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_review record;
begin
  if not (select private.operator_can('credit')) then raise exception 'access denied' using errcode = '42501'; end if;
  if p_artifact is null or p_artifact not in ('document', 'document-back', 'frame-0', 'frame-1', 'frame-2') then return null; end if;
  select e.id, s.store_id, s.application_id, e.document_back_sha256
    into v_review
  from private.contract_identity_verifications e
  join public.sales s on s.id = e.sale_id
  where e.id = p_id;
  if not found or p_artifact = 'document-back' and v_review.document_back_sha256 is null then return null; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'contract-identity' and name = p_id || '/' || p_artifact) then return null; end if;
  insert into public.audit_events(store_id, application_id, actor_id, event_type, details)
  values (v_review.store_id, v_review.application_id, (select auth.uid()), 'contract.identity_evidence_opened',
    jsonb_build_object('capture_id', p_id, 'artifact', p_artifact));
  return p_id || '/' || p_artifact;
end;
$$;
revoke all on function public.open_contract_identity_review_artifact(uuid, text) from public, anon, service_role;
grant execute on function public.open_contract_identity_review_artifact(uuid, text) to authenticated;

-- Retention is explicit: the health job must not remove identity evidence.
create or replace function public.contract_identity_artifacts_for_cleanup(p_limit integer)
returns setof text language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_limit is null or p_limit not between 1 and 1000 then raise exception 'invalid cleanup limit' using errcode = '22023'; end if;
  return query select o.name from storage.objects o where false;
end;
$$;
revoke all on function public.contract_identity_artifacts_for_cleanup(integer) from public, anon, authenticated;
grant execute on function public.contract_identity_artifacts_for_cleanup(integer) to service_role;

comment on table public.application_identity_artifacts is
  'Private identity evidence retained with each application capture attempt; access is operator-only and audited.';

notify pgrst, 'reload schema';
