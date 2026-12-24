CREATE OR REPLACE FUNCTION private.available_store_terms_offer(p_store_id uuid, p_actor uuid) RETURNS TABLE(offer_id uuid, document_id uuid, version text, title text, document_hash text, effective_on date, phone text, email text)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $_$
  select o.id,d.id,d.version,d.title,d.body_sha256,d.effective_on,
    regexp_replace(s.responsible_phone,'[^0-9]','','g'),lower(btrim(s.responsible_email))
  from public.stores s
  join public.store_terms_pilot p on p.store_id=s.id and p.enabled
  cross join lateral private.applicable_store_terms_document(s.id,s.parent_store_id is not null) current_document
  left join lateral (
    select upcoming.id
    from public.store_terms_offers candidate
    join public.store_terms_documents upcoming on upcoming.id=candidate.document_id and upcoming.kind=current_document.kind
    where candidate.store_id=s.id and candidate.representative_id=p_actor
      and upcoming.effective_on>(now() at time zone 'America/Sao_Paulo')::date
      and exists(select 1 from public.store_terms_acceptances a where a.store_id=s.id and a.document_id=current_document.id)
      and 2=(select count(*) from private.store_terms_notice_deliveries n where n.offer_id=candidate.id
        and n.status='accepted' and (n.accepted_at at time zone 'America/Sao_Paulo')::date<=n.deadline)
    order by upcoming.effective_on,upcoming.id limit 1
  ) future on true
  join public.store_terms_documents d on d.id=coalesce(future.id,current_document.id)
  join public.store_terms_offers o on o.store_id=s.id and o.document_id=d.id and o.representative_id=p_actor
  join auth.users u on u.id=p_actor and lower(btrim(u.email))=lower(btrim(s.responsible_email))
  join public.user_memberships m on m.user_id=u.id and m.active
  where s.id=p_store_id and s.active and length(regexp_replace(s.responsible_phone,'[^0-9]','','g')) in (10,11)
    and s.responsible_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    and ((m.store_id=s.id and m.role='store_admin') or (m.store_id is distinct from s.id
      and m.role in ('store_admin','store_staff') and (
        (m.role='store_admin' and m.store_id=s.parent_store_id and exists(select 1 from public.stores h where h.id=m.store_id and h.active))
        or exists(select 1 from public.store_branch_access a where a.user_id=p_actor and a.store_id=s.id and a.role='store_admin')
      )));
$_$;
