CREATE OR REPLACE FUNCTION private.store_terms_release_ready(p_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $_$
  with pilot as (
    select s.id from public.store_terms_pilot p join public.stores s on s.id=p.store_id where p.enabled and s.active
  )
  select exists(select 1 from private.store_terms_release_clearances c join public.platform_settings s on s.singleton
    where c.publication_id=p_id and c.creditor_cnpj=upper(regexp_replace(s.beneficiary_cnpj,'[^0-9A-Za-z]','','g'))
      and btrim(s.beneficiary_legal_name)<>'' and btrim(s.beneficiary_address)<>''
      and s.support_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
      and regexp_replace(s.support_phone,'[^0-9]','','g') ~ '^[0-9]{10,13}$')
    and exists(select 1 from pilot)
    and not exists(select id from pilot except select store_id from private.ready_store_terms_units(p_id))
    and not exists(
      select 1 from private.store_terms_release_units r
      join public.store_terms_publications p on p.id=r.publication_id
      join pilot on pilot.id=r.store_id
      where r.publication_id=p_id and r.source_sha256 is not null and not exists (
        select 1 from private.store_terms_source_rows(p.effective_on) s
        where (s.store_id,s.representation_id,s.source_sha256)=(r.store_id,r.representation_id,r.source_sha256)
      )
    );
$_$;
