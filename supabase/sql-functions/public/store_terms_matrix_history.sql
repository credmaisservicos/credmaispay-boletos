CREATE OR REPLACE FUNCTION public.store_terms_matrix_history() RETURNS TABLE(store_id uuid, store_name text, current_version text, accepted_version text, accepted_at timestamp with time zone, acceptance_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select s.id,concat_ws(' · ',s.name,nullif(btrim(s.neighborhood),'')),
    case when p.enabled and not exists(select 1 from public.store_terms_acceptances current_acceptance
      where current_acceptance.store_id=s.id and current_acceptance.document_id=d.id) then d.version end,
    a.document_version,a.accepted_at,a.id
  from public.stores s
  left join public.store_terms_pilot p on p.store_id=s.id
  left join lateral private.applicable_store_terms_document(s.id,true) d on true
  left join lateral (
    select e.document_version,e.accepted_at,e.id from public.store_terms_acceptances e
    join public.store_terms_documents signed on signed.id=e.document_id and signed.kind='adesao_unidade'
    where e.store_id=s.id order by signed.effective_on desc,e.accepted_at desc,e.id limit 1
  ) a on true
  where s.parent_store_id=(select private.network_root_id()) and s.parent_store_id=(select private.current_store_id())
    and s.active and (select private.is_store_admin()) and (p.enabled or a.id is not null)
  order by s.name,s.id;
$$;
