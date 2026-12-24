CREATE OR REPLACE FUNCTION public.store_terms_closure_context() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object('acceptance_id',coalesce(r.acceptance_id,a.id),'requested_at',r.requested_at,'reviewed_at',r.reviewed_at)
  from public.store_terms_pilot p
  join lateral (
    select e.id from public.store_terms_acceptances e join public.store_terms_documents d on d.id=e.document_id
    where e.store_id=p.store_id and d.kind in ('credenciamento','adesao_unidade')
    order by d.effective_on desc,e.accepted_at desc,e.id limit 1
  ) a on true
  left join private.store_terms_closure_requests r on r.store_id=p.store_id
  where p.store_id=(select private.current_store_id()) and p.enabled and (select private.is_store_admin());
$$;
