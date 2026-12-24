CREATE OR REPLACE FUNCTION public.store_terms_closure_requests(p_publication_id uuid) RETURNS TABLE(store_id uuid, store_name text, requested_at timestamp with time zone, reviewed_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select s.id,s.name,c.requested_at,c.reviewed_at
  from private.store_terms_closure_requests c
  join public.stores s on s.id=c.store_id
  join public.store_terms_acceptances a on a.id=c.acceptance_id
  join public.store_terms_publications p on p.version=a.document_version and p.published_at is not null
  where p.id=p_publication_id and (select private.operator_can('admin'))
  order by c.reviewed_at nulls first,c.requested_at,c.store_id;
$$;
