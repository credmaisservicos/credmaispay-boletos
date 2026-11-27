create function private.store_terms_branch_candidates(p_id uuid)
returns table(store_id uuid,representation_id uuid,source_sha256 text,source jsonb)
language sql stable set search_path='' as $$
  select s.store_id,s.representation_id,s.source_sha256,s.source
  from public.store_terms_publications p
  join private.store_terms_release_clearances c on c.publication_id=p.id
  join private.store_access_terms_identity identity on identity.publication_id=p.id
  join public.platform_settings settings on settings.singleton
    and c.creditor_cnpj=upper(regexp_replace(settings.beneficiary_cnpj,'[^0-9A-Za-z]','','g'))
    and identity.creditor_name=btrim(settings.beneficiary_legal_name)
  join lateral private.current_store_terms_document(true) d on d.version=p.version
  cross join lateral private.store_terms_source_rows(p.effective_on) s
  where p.id=p_id and p.published_at is not null and s.source->>'kind'='adesao_unidade'
    and not exists(select 1 from public.store_terms_offers o where o.store_id=s.store_id and o.document_id=d.id);
$$;

create function public.store_terms_branch_sources(p_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(s.source||jsonb_build_object('source_sha256',s.source_sha256)
    order by s.source->>'name',s.store_id),'[]'::jsonb)
  from private.store_terms_branch_candidates(p_id) s where (select private.operator_can('admin'));
$$;

create function public.install_store_terms_branch(p_id uuid,p_actor uuid,p_unit jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_release public.store_terms_publications; v_store uuid; v_proof uuid; v_hash text;
begin
  if (select auth.role()) is distinct from 'service_role' or not exists (
    select 1 from public.user_memberships m where m.user_id=p_actor and m.active and m.role='operator' and m.operator_role='admin'
  ) then raise exception 'administrator required' using errcode='42501'; end if;
  if jsonb_typeof(p_unit) is distinct from 'object' or nullif(btrim(p_unit->>'acceptance_text'),'') is null then
    raise exception 'invalid branch terms' using errcode='22023';
  end if;
  v_store:=(p_unit->>'store_id')::uuid;
  v_proof:=(p_unit->>'representation_id')::uuid;
  v_hash:=p_unit->>'source_sha256';
  perform pg_advisory_xact_lock(hashtextextended('store_terms_publication',0));
  select * into v_release from public.store_terms_publications where id=p_id and published_at is not null;
  if not found then raise exception 'published terms unavailable' using errcode='55000'; end if;
  if exists(select 1 from public.store_terms_offers o join public.store_terms_documents d on d.id=o.document_id
    where o.store_id=v_store and d.kind='adesao_unidade' and d.version=v_release.version) then return true; end if;
  if not exists(select 1 from private.store_terms_branch_candidates(p_id) s
    where (s.store_id,s.representation_id,s.source_sha256)=(v_store,v_proof,v_hash)
      and s.source #>> '{variables,unidade.credenciamento_versao}'=v_release.version) then
    raise exception 'branch terms sources changed or head office acceptance is missing' using errcode='55000';
  end if;
  insert into private.store_terms_release_units(publication_id,store_id,representation_id,source_sha256,rendered_body,commercial_annex,acceptance_text)
  values(p_id,v_store,v_proof,v_hash,p_unit->>'rendered_body',p_unit->>'commercial_annex',p_unit->>'acceptance_text');
  insert into public.store_terms_offers(store_id,document_id,representative_id,rendered_body,commercial_annex,acceptance_text,
    representative_name,representative_cpf_masked,representative_role,authority_verified_by,authority_verified_at,authority_proof_id)
  select s.store_id,d.id,s.representative_id,s.rendered_body,s.commercial_annex,p_unit->>'acceptance_text',s.representative_name,
    s.representative_cpf_masked,'Representante legal',s.reviewed_by,s.reviewed_at,s.representation_id
  from private.ready_store_terms_units(p_id) s
  join public.store_terms_documents d on d.kind=s.document_kind and d.version=v_release.version
  where s.store_id=v_store and s.document_kind='adesao_unidade';
  if not found then raise exception 'branch signatory or proof unavailable' using errcode='55000'; end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,p_actor,'store.terms_branch_offer_created',jsonb_build_object('publication_id',p_id,'version',v_release.version,'proof_id',v_proof));
  return true;
end;
$$;
revoke all on function private.store_terms_branch_candidates(uuid),public.store_terms_branch_sources(uuid),
  public.install_store_terms_branch(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.store_terms_branch_sources(uuid) to authenticated;
grant execute on function public.install_store_terms_branch(uuid,uuid,jsonb) to service_role;
