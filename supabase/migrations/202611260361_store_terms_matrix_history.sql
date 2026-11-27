create function public.store_terms_matrix_history()
returns table(store_id uuid,store_name text,current_version text,accepted_version text,accepted_at timestamptz,acceptance_id uuid)
language sql stable security definer set search_path='' as $$
  select s.id,concat_ws(' · ',s.name,nullif(btrim(s.neighborhood),'')),
    case when p.enabled then d.version end,a.document_version,a.accepted_at,a.id
  from public.stores s
  left join public.store_terms_pilot p on p.store_id=s.id
  left join lateral private.current_store_terms_document(true) d on true
  left join lateral (
    select e.document_version,e.accepted_at,e.id from public.store_terms_acceptances e
    join public.store_terms_documents signed on signed.id=e.document_id and signed.kind='adesao_unidade'
    where e.store_id=s.id order by signed.effective_on desc,e.accepted_at desc,e.id limit 1
  ) a on true
  where s.parent_store_id=(select private.network_root_id()) and s.parent_store_id=(select private.current_store_id())
    and s.active and (select private.is_store_admin()) and (p.enabled or a.id is not null)
  order by s.name,s.id;
$$;

revoke all on function public.store_terms_matrix_history() from public,anon,authenticated,service_role;
grant execute on function public.store_terms_matrix_history() to authenticated;
