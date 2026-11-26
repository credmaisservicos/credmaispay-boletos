create table public.store_terms_pilot (
  store_id uuid primary key references public.stores(id),
  enabled boolean not null default false
);

create table public.store_terms_documents (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in (
    'credenciamento', 'condicoes_comerciais', 'antecipacao', 'conferencia_fraude',
    'dados_pessoais', 'plataforma_api', 'b2b', 'adesao_unidade', 'responsabilidade_acesso',
    'texto_tela_aceite', 'aviso_alteracao', 'encerramento'
  )),
  version text not null check (length(btrim(version)) between 1 and 80),
  title text not null check (length(btrim(title)) between 1 and 250),
  body text not null check (btrim(body) <> ''),
  body_sha256 text generated always as (encode(extensions.digest(body, 'sha256'), 'hex')) stored,
  effective_on date not null,
  published_at timestamptz not null default now(),
  published_by uuid not null,
  unique (kind, version),
  unique (id, version, body_sha256)
);

create table public.store_terms_acceptances (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  document_id uuid not null,
  document_version text not null,
  document_sha256 text not null,
  rendered_body text not null check (btrim(rendered_body) <> ''),
  rendered_sha256 text generated always as (encode(extensions.digest(rendered_body, 'sha256'), 'hex')) stored,
  commercial_annex text not null,
  commercial_annex_sha256 text generated always as (encode(extensions.digest(commercial_annex, 'sha256'), 'hex')) stored,
  accepted_by uuid not null,
  representative_name text not null check (btrim(representative_name) <> ''),
  representative_cpf_masked text not null check (representative_cpf_masked ~ '^\*{3}\.[0-9]{3}\.[0-9]{3}-\*{2}$'),
  representative_role text not null check (btrim(representative_role) <> ''),
  authority_declaration text not null,
  ip inet not null,
  user_agent text not null,
  aal text not null check (aal in ('aal1', 'aal2')),
  accepted_at timestamptz not null default now(),
  pdf_id uuid,
  foreign key (document_id, document_version, document_sha256)
    references public.store_terms_documents(id, version, body_sha256),
  unique (store_id, document_id, accepted_by)
);

alter table public.store_terms_pilot enable row level security;
alter table public.store_terms_documents enable row level security;
alter table public.store_terms_acceptances enable row level security;

revoke all on public.store_terms_pilot, public.store_terms_documents, public.store_terms_acceptances
  from public, anon, authenticated, service_role;
grant select on public.store_terms_pilot, public.store_terms_documents, public.store_terms_acceptances
  to authenticated;

create policy pilot_read on public.store_terms_pilot for select to authenticated
  using (private.operator_can('admin') or store_id = (select private.current_store_id()));

create policy terms_documents_read on public.store_terms_documents for select to authenticated
  using (
    private.operator_can('admin') or exists (
      select 1 from public.store_terms_pilot pilot
      where pilot.store_id = (select private.current_store_id()) and pilot.enabled
    )
  );

create policy terms_acceptances_read on public.store_terms_acceptances for select to authenticated
  using (
    private.operator_can('admin') or (
      store_id = (select private.current_store_id())
      and (private.is_store_admin() or accepted_by = (select auth.uid()))
    )
  );

create function private.prevent_published_store_terms_changes()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'published store terms are immutable' using errcode = '55000';
end;
$$;

revoke all on function private.prevent_published_store_terms_changes() from public, anon, authenticated, service_role;

create trigger immutable_published_store_terms
  before update or delete on public.store_terms_documents
  for each row execute function private.prevent_published_store_terms_changes();
