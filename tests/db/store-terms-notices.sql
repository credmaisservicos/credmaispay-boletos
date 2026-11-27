-- requires: store-terms-signing.sql
do $$
declare
  v_prior public.store_terms_acceptances; v_store public.stores; v_current uuid; v_future uuid;
  v_template uuid; v_published_by uuid:=gen_random_uuid(); v_proposed_by uuid:=gen_random_uuid();
  v_claim uuid:=gen_random_uuid(); v_job jsonb; v_future_offer uuid; v_current_offer uuid;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  select * into strict v_prior from public.store_terms_acceptances where rendered_body='Texto apresentado QA';
  select * into strict v_store from public.stores where id=v_prior.store_id;
  -- The signing fixture already inserts 2.0 as effective today without an offer.
  select id into strict v_current from public.store_terms_documents where kind='credenciamento' and version='2.0';
  insert into public.store_terms_documents(kind,version,title,body,effective_on,published_by) values
    ('credenciamento','3.0','Contrato futuro QA','Texto futuro QA',v_today+30,v_published_by),
    ('aviso_alteracao','2.0','Aviso QA','Modelo de aviso vigente QA',v_today,v_published_by),
    ('aviso_alteracao','3.0','Aviso QA','Modelo de aviso futuro QA',v_today+30,v_published_by);
  select id into strict v_future from public.store_terms_documents where kind='credenciamento' and version='3.0';
  insert into public.store_terms_publications(version,effective_on,documents,proposed_by,published_by,published_at) values
    ('2.0',v_today,'[]',v_proposed_by,v_published_by,now()),
    ('3.0',v_today+30,'[]',v_proposed_by,v_published_by,now());
  insert into public.store_terms_offers(store_id,document_id,representative_id,rendered_body,commercial_annex,representative_name,
    representative_cpf_masked,representative_role,authority_verified_by,authority_verified_at,authority_proof_id)
  select store_id,v_current,representative_id,'Versão efetiva QA','Anexo efetivo QA',representative_name,
    representative_cpf_masked,representative_role,authority_verified_by,authority_verified_at,authority_proof_id
  from public.store_terms_offers where document_id=v_prior.document_id returning id into v_current_offer;
  insert into public.store_terms_offers(store_id,document_id,representative_id,rendered_body,commercial_annex,representative_name,
    representative_cpf_masked,representative_role,authority_verified_by,authority_verified_at,authority_proof_id)
  select store_id,v_future,representative_id,'Versão futura QA','Anexo futuro QA',representative_name,
    representative_cpf_masked,representative_role,authority_verified_by,authority_verified_at,authority_proof_id
  from public.store_terms_offers where document_id=v_prior.document_id returning id into v_future_offer;
  if (select count(*) from private.store_terms_notice_deliveries where offer_id=v_future_offer and deadline=v_today)<>2 then
    raise exception 'publication did not queue one notice per channel with the legal deadline';
  end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_prior.accepted_by)::text,true);
  set local role authenticated;
  if public.store_terms_required() or public.store_terms_signing_context()->>'version' is distinct from '1.0' then
    raise exception 'a missed advance notice superseded the accepted terms';
  end if;
  if public.store_terms_notice_banner()->>'version' is distinct from '3.0' or
    public.store_terms_upcoming_notice()->>'previous_annex' is distinct from v_prior.commercial_annex then
    raise exception 'the active unit did not get the upcoming terms and prior evidence';
  end if;
  if has_function_privilege('authenticated','public.claim_store_terms_change_notice(uuid)','execute') then
    raise exception 'the browser can claim private contact details';
  end if;
  perform set_config('request.headers',jsonb_build_object('x-active-store',gen_random_uuid())::text,true);
  if public.store_terms_notice_banner() is not null then raise exception 'unrelated unit could read upcoming terms'; end if;
  reset role;
  perform set_config('request.headers','{}',true);
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  v_job:=public.claim_store_terms_change_notice(v_claim);
  if v_job->>'offer_id' is distinct from v_future_offer::text or v_job->>'channel' is distinct from 'email'
    or v_job->>'recipient' is distinct from v_store.responsible_email then raise exception 'future email was not claimed'; end if;
  if public.finish_store_terms_change_notice(v_future_offer,'email',gen_random_uuid(),'accepted') then
    raise exception 'another claim could close the delivery';
  end if;
  if not public.finish_store_terms_change_notice(v_future_offer,'email',v_claim,'accepted') then raise exception 'email outcome was not stored'; end if;
  v_job:=public.claim_store_terms_change_notice(v_claim);
  if v_job->>'channel' is distinct from 'whatsapp' then raise exception 'future WhatsApp was not claimed'; end if;
  if not public.finish_store_terms_change_notice(v_future_offer,'whatsapp',v_claim,'unknown') then raise exception 'ambiguous delivery was not stored'; end if;
  if public.claim_store_terms_change_notice(v_claim) is not null then raise exception 'expired or ambiguous delivery was retried'; end if;
  reset role;
  if (select count(*) from public.audit_events where store_id=v_store.id and event_type='store.terms_change_notice')<>2 then
    raise exception 'notice channel outcomes were not audited';
  end if;
  update private.store_terms_notice_deliveries set status='accepted',accepted_at=now()-interval '30 days'
  where offer_id=v_current_offer and channel='email';
  if private.store_terms_required(v_store.id) then raise exception 'a single channel activated the new version'; end if;
  update private.store_terms_notice_deliveries set status='accepted',accepted_at=now()-interval '29 days'
  where offer_id=v_current_offer and channel='whatsapp';
  if private.store_terms_required(v_store.id) then raise exception 'a late WhatsApp notice activated the new version'; end if;
  update private.store_terms_notice_deliveries set accepted_at=now()-interval '30 days'
  where offer_id=v_current_offer and channel='whatsapp';
  if not private.store_terms_required(v_store.id) then raise exception 'timely notices did not activate the version'; end if;
end;
$$;
