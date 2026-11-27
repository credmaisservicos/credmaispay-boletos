-- Keep the request and its accepted version in the same snapshot as the counts.
create or replace function public.store_terms_closure_preview(p_publication_id uuid,p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform private.require_store_terms_administrator();
  return (
    select jsonb_build_object(
      'store_name',s.name,
      'request',jsonb_build_object(
        'location',nullif(concat_ws(' · ',nullif(btrim(s.neighborhood),''),
          nullif(concat_ws('/',nullif(btrim(s.city),''),nullif(btrim(s.state),'')),'')),''),
        'version',v.version,
        'requested_at',c.requested_at,
        'reviewed_at',c.reviewed_at
      ),
      'pre_applications',coalesce((
        select jsonb_object_agg(status,total) from (
          select f.status,count(*) as total from public.pre_applications f where f.store_id=s.id group by f.status
        ) counts
      ),'{}'::jsonb),
      'applications',coalesce((
        select jsonb_object_agg(status,total) from (
          select a.status,count(*) as total from public.applications a where a.store_id=s.id group by a.status
        ) counts
      ),'{}'::jsonb),
      'sales',coalesce((
        select jsonb_object_agg(status,total) from (
          select v.status,count(*) as total from public.sales v where v.store_id=s.id group by v.status
        ) counts
      ),'{}'::jsonb),
      'advances',coalesce((
        select jsonb_object_agg(status,total) from (
          select p.status,count(*) as total from public.store_payouts p
          where p.store_id=s.id and p.source='advance' group by p.status
        ) counts
      ),'{}'::jsonb)
    )
    from private.store_terms_closure_requests c
    join public.stores s on s.id=c.store_id
    join public.store_terms_acceptances e on e.id=c.acceptance_id and e.store_id=c.store_id
    join public.store_terms_documents d on d.id=e.document_id and d.kind in ('credenciamento','adesao_unidade')
    join public.store_terms_publications v on v.version=e.document_version and v.published_at is not null
    where c.store_id=p_store_id and c.reviewed_at is not null and v.id=p_publication_id
  );
end;
$$;
notify pgrst,'reload schema';
