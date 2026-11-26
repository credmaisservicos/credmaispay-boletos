do $$
declare
  v_store uuid:=gen_random_uuid();
  v_owner uuid:=gen_random_uuid();
  v_other uuid:=gen_random_uuid();
  v_offer uuid;
  v_document uuid;
  v_challenge uuid:=gen_random_uuid();
  v_customer uuid:=gen_random_uuid();
  v_application uuid:=gen_random_uuid();
  v_proof uuid:=gen_random_uuid();
  v_result text;
begin
  insert into auth.users(id,email) values (v_owner,'owner-'||v_owner||'@example.invalid'),(v_other,'other-'||v_other||'@example.invalid');
  insert into public.stores(id,name,slug,responsible_email,responsible_phone) values (v_store,'Loja QA','terms-signing-qa-'||v_store,
    'owner-'||v_owner||'@example.invalid','11999999999');
  insert into public.store_terms_pilot(store_id,enabled) values (v_store,true);
  insert into public.user_memberships(user_id,store_id,role) values (v_owner,v_store,'store_admin'),(v_other,v_store,'store_staff');
  insert into public.store_terms_documents(kind,version,title,body,effective_on,published_by)
  values ('credenciamento','1.0','Contrato QA','Texto base QA',(now() at time zone 'America/Sao_Paulo')::date-1,v_other)
  returning id into v_document;
  insert into public.store_terms_representation(id,store_id,representative_id,kind,object_path,status,reviewed_by,reviewed_at)
  values (v_proof,v_store,v_owner,'procuracao',v_store||'/'||v_proof||'.pdf','approved',v_other,now());
  insert into public.store_terms_offers(store_id,document_id,representative_id,rendered_body,commercial_annex,
    representative_name,representative_cpf_masked,representative_role,authority_verified_by,authority_verified_at,authority_proof_id)
  values (v_store,v_document,v_owner,'Texto apresentado QA','Anexo apresentado QA','Responsável QA','***.123.456-**',
    'Representante legal',v_other,now(),v_proof) returning id into v_offer;
  insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by)
  values(v_customer,v_store,'Cliente QA','19100000146','','',v_owner);
  insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_installment_count,
    proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
  values(v_application,gen_random_uuid(),v_store,v_customer,10000,2,5000,current_date,v_owner,now());
  begin
    update public.applications set status='submitted' where id=v_application;
    raise exception 'the pilot submitted before accepting the current terms';
  exception when object_not_in_prerequisite_state then null; end;
  update public.applications set status='cancelled' where id=v_application;
  if (select status from public.applications where id=v_application) is distinct from 'cancelled' then
    raise exception 'the pilot must still be able to cancel a draft';
  end if;
  update public.applications set status='draft' where id=v_application;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_other)::text,true);
  set local role authenticated;
  if public.store_terms_signing_context() is not null then raise exception 'staff saw the signing context'; end if;
  if has_function_privilege('authenticated','public.begin_store_terms_signing(uuid,uuid,uuid,text,text)','execute')
    or has_function_privilege('authenticated','public.finish_store_terms_signing(uuid,uuid,uuid,text,text,inet,text,text)','execute') then
    raise exception 'the browser can supply forged verification hashes';
  end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_owner)::text,true);
  if public.store_terms_signing_context()->>'id' is distinct from v_offer::text then raise exception 'the authorized representative cannot see their offer'; end if;
  reset role;

  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  if public.begin_store_terms_signing(v_offer,v_other,v_challenge,repeat('a',64),repeat('b',64)) is not null then
    raise exception 'another actor issued a challenge for this offer';
  end if;
  if public.begin_store_terms_signing(v_offer,v_owner,v_challenge,repeat('a',64),repeat('b',64))->>'id' is distinct from v_challenge::text then
    raise exception 'valid challenge did not start';
  end if;
  if public.begin_store_terms_signing(v_offer,v_owner,gen_random_uuid(),repeat('a',64),repeat('b',64)) is not null then
    raise exception 'a second challenge was allowed before the first expired';
  end if;
  v_result:=public.finish_store_terms_signing(v_offer,v_other,v_challenge,repeat('a',64),repeat('b',64),'192.0.2.10','QA','aal2');
  if v_result is distinct from 'unavailable' then raise exception 'another actor used the signing challenge'; end if;
  v_result:=public.finish_store_terms_signing(v_offer,v_owner,v_challenge,repeat('a',64),repeat('c',64),'192.0.2.10','QA','aal2');
  if v_result is distinct from 'wrong_code' then raise exception 'one valid channel was sufficient'; end if;
  reset role;
  if exists(select 1 from public.store_terms_acceptances where store_id=v_store) then raise exception 'signing recorded before both codes'; end if;
  set local role service_role;
  v_result:=public.finish_store_terms_signing(v_offer,v_owner,v_challenge,repeat('a',64),repeat('b',64),'192.0.2.10','QA','aal2');
  if v_result is distinct from 'accepted' then raise exception 'valid pair did not record an acceptance'; end if;
  v_result:=public.finish_store_terms_signing(v_offer,v_owner,v_challenge,repeat('a',64),repeat('b',64),'192.0.2.10','QA','aal2');
  if v_result is distinct from 'accepted' then raise exception 'retry was not idempotent'; end if;
  reset role;
  if (select count(*) from public.store_terms_acceptances where store_id=v_store and document_id=v_document and accepted_by=v_owner
    and rendered_body='Texto apresentado QA' and commercial_annex='Anexo apresentado QA' and ip='192.0.2.10')<>1 then
    raise exception 'the evidence did not preserve the reviewed text, terms and IP';
  end if;
  if (select count(*) from public.audit_events where store_id=v_store and event_type='store.terms_accepted')<>1 then
    raise exception 'signing did not create one audit record';
  end if;
  update public.applications set status='submitted' where id=v_application;
  insert into public.store_terms_documents(kind,version,title,body,effective_on,published_by)
  values ('credenciamento','2.0','Contrato QA 2','Texto base QA 2',(now() at time zone 'America/Sao_Paulo')::date,v_other);
  update public.applications set status='in_review' where id=v_application;
  begin
    insert into public.applications(request_key,store_id,customer_id,status,proposed_sale_amount_cents,proposed_installment_count,
      proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
    values(gen_random_uuid(),v_store,v_customer,'submitted',10000,2,5000,current_date,v_owner,now());
    raise exception 'a prior acceptance still authorized a new request';
  exception when object_not_in_prerequisite_state then null; end;
end;
$$;
