-- requires: store-terms-signing.sql
do $$
declare
  v_acceptance public.store_terms_acceptances;
  v_claim uuid:=gen_random_uuid();
  v_copy jsonb;
  v_bytes bytea:=convert_to('%PDF-1.4 synthetic fixture','UTF8');
  v_digest text:=encode(extensions.digest(v_bytes,'sha256'),'hex');
begin
  select * into strict v_acceptance from public.store_terms_acceptances where rendered_body='Texto apresentado QA';
  update public.stores set responsible_email='different@example.invalid' where id=v_acceptance.store_id;
  if has_function_privilege('authenticated','public.claim_store_terms_pdf_copy(uuid)','execute') then
    raise exception 'a browser can obtain signed copies outside its active unit';
  end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_acceptance.accepted_by)::text,true);
  set local role authenticated;
  if public.store_terms_evidence_for_pdf(v_acceptance.id)->>'pdf_pending' is distinct from 'true' then
    raise exception 'the download rendered a different copy before the original PDF was saved';
  end if;
  reset role;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  v_copy:=public.claim_store_terms_pdf_copy(v_claim);
  if v_copy->>'acceptance_id' is distinct from v_acceptance.id::text
    or v_copy->>'recipient' is distinct from 'owner-'||v_acceptance.accepted_by||'@example.invalid'
    or v_copy->'evidence'->>'rendered_sha256' is distinct from v_acceptance.rendered_sha256 then
    raise exception 'the signature did not queue the signed evidence for the verified e-mail';
  end if;
  if public.claim_store_terms_pdf_copy(gen_random_uuid()) is not null then raise exception 'two workers claimed one copy'; end if;
  if public.save_store_terms_pdf_copy(v_acceptance.id,gen_random_uuid(),encode(v_bytes,'base64')) is not null then
    raise exception 'a stale worker wrote a PDF';
  end if;
  if public.save_store_terms_pdf_copy(v_acceptance.id,v_claim,encode(v_bytes,'base64')) is distinct from v_digest then
    raise exception 'the stored PDF hash does not match the bytes';
  end if;
  if public.save_store_terms_pdf_copy(v_acceptance.id,v_claim,encode(convert_to('%PDF-1.4 replacement','UTF8'),'base64')) is not null then
    raise exception 'the PDF bytes were replaced';
  end if;
  if public.finish_store_terms_pdf_copy(v_acceptance.id,v_claim,'unknown') is distinct from true
    or public.claim_store_terms_pdf_copy(gen_random_uuid()) is not null then
    raise exception 'an ambiguous delivery needs a retry delay';
  end if;
  reset role;
  update private.store_terms_pdf_copies set next_attempt_at=now(),first_claim_at=now()-interval '24 hours'
    where acceptance_id=v_acceptance.id;
  set local role service_role;
  if public.claim_store_terms_pdf_copy(gen_random_uuid()) is not null then
    raise exception 'the worker retried after the provider idempotency window';
  end if;
  reset role;
  update private.store_terms_pdf_copies set first_claim_at=now() where acceptance_id=v_acceptance.id;
  set local role service_role;
  v_claim:=gen_random_uuid();
  v_copy:=public.claim_store_terms_pdf_copy(v_claim);
  if decode(v_copy->>'pdf_base64','base64') is distinct from v_bytes or v_copy->>'may_email' is distinct from 'true' then
    raise exception 'a retry must present the stored PDF and use its delivery window';
  end if;
  if public.finish_store_terms_pdf_copy(v_acceptance.id,v_claim,'accepted') is distinct from true then
    raise exception 'the active claim did not record provider acceptance';
  end if;
  if public.finish_store_terms_pdf_copy(v_acceptance.id,v_claim,'accepted') is distinct from false then
    raise exception 'only an active delivery may record acceptance by the mail provider';
  end if;
  reset role;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_acceptance.accepted_by)::text,true);
  set local role authenticated;
  v_copy:=public.store_terms_evidence_for_pdf(v_acceptance.id);
  if decode(v_copy->>'pdf_base64','base64') is distinct from v_bytes or v_copy->>'pdf_sha256' is distinct from v_digest then
    raise exception 'the download does not return the original copy';
  end if;
  reset role;
end;
$$;
