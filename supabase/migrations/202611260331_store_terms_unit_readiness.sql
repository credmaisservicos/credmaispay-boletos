create table private.store_terms_release_units (
  publication_id uuid not null references public.store_terms_publications(id),
  store_id uuid not null references public.stores(id),
  representation_id uuid not null references public.store_terms_representation(id),
  rendered_body text not null check (btrim(rendered_body)<>'' and rendered_body !~ '\{\{|\}\}'),
  commercial_annex text not null check (btrim(commercial_annex)<>'' and commercial_annex !~ '\{\{|\}\}'),
  primary key (publication_id,store_id)
);
alter table private.store_terms_release_units enable row level security;
revoke all on private.store_terms_release_units from public,anon,authenticated,service_role;

create function private.ready_store_terms_units(p_id uuid)
returns table(store_id uuid,document_kind text,representation_id uuid,representative_id uuid,representative_name text,
  representative_cpf_masked text,reviewed_by uuid,reviewed_at timestamptz,rendered_body text,commercial_annex text)
language sql stable set search_path='' as $$
  select s.id,case when s.parent_store_id is null then 'credenciamento' else 'adesao_unidade' end,
    p.id,p.representative_id,btrim(s.responsible_name),
    regexp_replace(x.cpf,'^[0-9]{3}([0-9]{3})([0-9]{3})[0-9]{2}$','***.\1.\2-**'),
    p.reviewed_by,p.reviewed_at,r.rendered_body,r.commercial_annex
  from private.store_terms_release_units r
  join public.stores s on s.id=r.store_id and s.active
  join public.store_terms_pilot flag on flag.store_id=s.id and flag.enabled
  join public.store_terms_representation p on p.id=r.representation_id and p.store_id=s.id and p.status='approved'
  join auth.users u on u.id=p.representative_id and lower(btrim(u.email))=lower(btrim(s.responsible_email))
  join public.user_memberships m on m.user_id=u.id and m.active
  cross join lateral (select regexp_replace(coalesce(s.responsible_cpf,s.owner_cpf,''),'[^0-9]','','g') as cpf) x
  where r.publication_id=p_id and p.reviewed_by is not null and p.reviewed_at is not null
    and btrim(s.responsible_name)<>'' and private.valid_cpf(x.cpf)
    and length(regexp_replace(s.responsible_phone,'[^0-9]','','g')) in (10,11)
    and s.responsible_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    and ((m.store_id=s.id and m.role='store_admin') or (m.store_id is distinct from s.id
      and m.role in ('store_admin','store_staff') and (
        (m.role='store_admin' and m.store_id=s.parent_store_id and exists(select 1 from public.stores h where h.id=m.store_id and h.active))
        or exists(select 1 from public.store_branch_access a where a.user_id=p.representative_id and a.store_id=s.id and a.role='store_admin')
    )));
$$;
revoke all on function private.ready_store_terms_units(uuid) from public,anon,authenticated,service_role;

create or replace function private.store_terms_release_ready(p_id uuid)
returns boolean language sql stable set search_path='' as $$
  with pilot as (
    select s.id from public.store_terms_pilot p join public.stores s on s.id=p.store_id where p.enabled and s.active
  )
  select exists(select 1 from private.store_terms_release_clearances c join public.platform_settings s on s.singleton
    where c.publication_id=p_id and c.creditor_cnpj=upper(regexp_replace(s.beneficiary_cnpj,'[^0-9A-Za-z]','','g'))
      and btrim(s.beneficiary_legal_name)<>'' and btrim(s.beneficiary_address)<>''
      and s.support_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
      and regexp_replace(s.support_phone,'[^0-9]','','g') ~ '^[0-9]{10,13}$')
    and exists(select 1 from pilot)
    and not exists(select id from pilot except select store_id from private.ready_store_terms_units(p_id));
$$;

create function private.install_store_terms_offers()
returns trigger language plpgsql set search_path='' as $$
begin
  if not private.store_terms_release_ready(new.id) then
    raise exception 'terms release is not ready for every pilot store' using errcode='55000';
  end if;
  insert into public.store_terms_offers(store_id,document_id,representative_id,rendered_body,commercial_annex,
    representative_name,representative_cpf_masked,representative_role,authority_verified_by,authority_verified_at,authority_proof_id)
  select p.store_id,d.id,p.representative_id,p.rendered_body,p.commercial_annex,p.representative_name,p.representative_cpf_masked,
    'Representante legal',p.reviewed_by,p.reviewed_at,p.representation_id
  from private.ready_store_terms_units(new.id) p
  join public.store_terms_documents d on d.kind=p.document_kind and d.version=new.version;
  return new;
end;
$$;
revoke all on function private.install_store_terms_offers() from public,anon,authenticated,service_role;
create trigger install_store_terms_offers_after_publication after update of published_at on public.store_terms_publications
  for each row when (old.published_at is null and new.published_at is not null) execute function private.install_store_terms_offers();
