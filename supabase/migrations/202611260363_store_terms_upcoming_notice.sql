create function public.store_terms_upcoming_notice()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('previous_version',a.document_version,'version',next.version,'effective_on',next.effective_on,
    'previous_body',a.rendered_body,'previous_annex',a.commercial_annex,'upcoming_body',o.rendered_body,'upcoming_annex',o.commercial_annex)
  from public.stores s join public.store_terms_pilot p on p.store_id=s.id and p.enabled
  join public.store_terms_offers o on o.store_id=s.id
  join public.store_terms_documents next on next.id=o.document_id
    and next.kind=case when s.parent_store_id is null then 'credenciamento' else 'adesao_unidade' end
  join public.store_terms_publications r on r.version=next.version and r.published_at is not null
  join lateral (
    select a.document_version,a.rendered_body,a.commercial_annex from public.store_terms_acceptances a
    join public.store_terms_documents previous on previous.id=a.document_id and previous.kind=next.kind
    where a.store_id=s.id and previous.effective_on<= (now() at time zone 'America/Sao_Paulo')::date
    order by previous.effective_on desc,a.accepted_at desc,a.id limit 1
  ) a on true
  where s.id=(select private.current_store_id()) and (select private.is_store_admin())
    and next.effective_on>(now() at time zone 'America/Sao_Paulo')::date
  order by next.effective_on,o.id limit 1;
$$;
revoke all on function public.store_terms_upcoming_notice() from public,anon,authenticated,service_role;
grant execute on function public.store_terms_upcoming_notice() to authenticated;
