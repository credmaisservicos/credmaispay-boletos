-- requires: store-terms-notices.sql
do $$
declare
  v_actor uuid; v_store uuid; v_current uuid; v_future uuid; v_current_version uuid; v_future_version uuid;
  v_claim uuid:=gen_random_uuid(); v_claims jsonb;
begin
  select store_id,accepted_by into strict v_store,v_actor from public.store_terms_acceptances where rendered_body='Texto apresentado QA';
  select o.id,d.id into strict v_current,v_current_version from public.store_terms_offers o
  join public.store_terms_documents d on d.id=o.document_id where o.store_id=v_store and d.version='2.0';
  select o.id,d.id into strict v_future,v_future_version from public.store_terms_offers o
  join public.store_terms_documents d on d.id=o.document_id where o.store_id=v_store and d.version='3.0';
  v_claims:=jsonb_build_object('role','authenticated','aal','aal2','sub',v_actor);
  perform set_config('request.jwt.claims',v_claims::text,true);
  set local role authenticated;
  if public.store_terms_signing_context()->>'id' is distinct from v_current::text or not public.store_terms_required() then
    raise exception 'a future notice changed the required current document';
  end if;
  reset role;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  if public.begin_store_terms_signing(v_future,v_actor,v_claim,repeat('a',64),repeat('b',64)) is not null then
    raise exception 'signing could start for a version without both notices';
  end if;
  reset role;
  update private.store_terms_notice_deliveries set status='accepted',accepted_at=now()
  where offer_id=v_future and channel='whatsapp';
  set local role service_role;
  if public.begin_store_terms_signing(v_future,v_actor,v_claim,repeat('a',64),repeat('b',64)) is not null then
    raise exception 'a future offer displaced the required current one';
  end if;
  if public.begin_store_terms_signing(v_current,v_actor,v_claim,repeat('a',64),repeat('b',64))->>'id' is distinct from v_claim::text then
    raise exception 'the current acceptance could not start';
  end if;
  if public.finish_store_terms_signing(v_current,v_actor,v_claim,repeat('a',64),repeat('b',64),'192.0.2.10','QA','aal2') is distinct from 'accepted' then
    raise exception 'the current acceptance failed';
  end if;
  reset role;
  perform set_config('request.jwt.claims',v_claims::text,true);
  set local role authenticated;
  if public.store_terms_signing_context()->>'id' is distinct from v_future::text or public.store_terms_required() then
    raise exception 'the announced successor was not optional before its effective date';
  end if;
  reset role;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  v_claim:=gen_random_uuid();
  if public.begin_store_terms_signing(v_future,v_actor,v_claim,repeat('a',64),repeat('b',64))->>'id' is distinct from v_claim::text then
    raise exception 'early acceptance did not offer a challenge';
  end if;
  if public.finish_store_terms_signing(v_future,v_actor,v_claim,repeat('a',64),repeat('b',64),'192.0.2.10','QA','aal2') is distinct from 'accepted' then
    raise exception 'early acceptance did not preserve the normal two-code flow';
  end if;
  reset role;
  if not exists(select 1 from public.store_terms_acceptances where store_id=v_store and document_id=v_future_version and commercial_annex='Anexo futuro QA')
    or (select id from private.applicable_store_terms_document(v_store,false)) is distinct from v_current_version then
    raise exception 'early acceptance altered effectiveness or the future annex';
  end if;
end;
$$;
