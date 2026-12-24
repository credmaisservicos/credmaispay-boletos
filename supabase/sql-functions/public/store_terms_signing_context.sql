CREATE OR REPLACE FUNCTION public.store_terms_signing_context() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object('id',o.id,'version',a.version,'title',a.title,'effective_on',a.effective_on,
    'body',o.rendered_body,'annex',o.commercial_annex,'acceptance_text',o.acceptance_text,'representative_name',o.representative_name,
    'challenge_id',(select c.id from private.store_terms_signing_challenges c where c.store_id=o.store_id
      and c.offer_id=o.id and c.actor_id=o.representative_id and c.consumed_at is null
      and c.created_at>now()-interval '10 minutes' order by c.created_at desc limit 1),
    'accepted',exists(select 1 from public.store_terms_acceptances e
      where e.store_id=o.store_id and e.document_id=o.document_id and e.accepted_by=o.representative_id))
  from private.available_store_terms_offer((select private.current_store_id()),(select auth.uid())) a
  join public.store_terms_offers o on o.id=a.offer_id where (select private.is_store_admin());
$$;
