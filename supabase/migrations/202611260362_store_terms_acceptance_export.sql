create index store_terms_acceptances_by_document on public.store_terms_acceptances(document_id,store_id,accepted_at);

create function public.export_store_terms_acceptances(p_publication_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_version text; v_rows jsonb;
begin
  if not (select private.operator_can('admin')) then raise exception 'administrator required' using errcode='42501'; end if;
  select p.version into v_version from public.store_terms_publications p where p.id=p_publication_id and p.published_at is not null;
  if not found then return null; end if;
  select coalesce(jsonb_agg(to_jsonb(data) order by data.store_name,data.store_id,data.accepted_at,data.acceptance_id),'[]'::jsonb)
    into v_rows
  from (
    select a.id as acceptance_id,a.store_id,s.name as store_name,d.kind as document_kind,a.document_version,a.accepted_at,
      a.document_sha256,a.rendered_sha256,a.commercial_annex_sha256
    from public.store_terms_documents d join public.store_terms_acceptances a on a.document_id=d.id
    join public.stores s on s.id=a.store_id
    where d.version=v_version and d.kind in ('credenciamento','adesao_unidade')
  ) data;
  insert into public.audit_events(actor_id,event_type,details)
  values((select auth.uid()),'data.exported',jsonb_build_object('scope','operador/contratos-loja',
    'publication_id',p_publication_id,'version',v_version,'row_count',jsonb_array_length(v_rows)));
  return v_rows;
end;
$$;
revoke all on function public.export_store_terms_acceptances(uuid) from public,anon,authenticated,service_role;
grant execute on function public.export_store_terms_acceptances(uuid) to authenticated;
