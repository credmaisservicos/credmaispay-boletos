CREATE OR REPLACE FUNCTION private.ready_store_terms_units(p_id uuid) RETURNS TABLE(store_id uuid, document_kind text, representation_id uuid, representative_id uuid, representative_name text, representative_cpf_masked text, reviewed_by uuid, reviewed_at timestamp with time zone, rendered_body text, commercial_annex text)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $_$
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
$_$;
