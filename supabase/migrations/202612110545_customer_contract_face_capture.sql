-- Customer-app contract signing reuses the active identity document from the application.
-- Only the three live face frames are supplied at acceptance.
update storage.buckets set file_size_limit=20000000 where id='contract-identity';
create function public.customer_contract_face_capture_info(p_token text, p_sale_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_contract public.sale_contracts; v_app uuid; v_store uuid; v_document public.application_documents;
  v_context text; v_state text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if private.customer_session_cpf(p_token) is null then return jsonb_build_object('state','invalid_session'); end if;
  select sc.* into v_contract from public.sale_contracts sc join public.sales s on s.id=sc.sale_id
  join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id
  where sc.sale_id=p_sale_id and s.status='active' and c.cpf=private.customer_session_cpf(p_token)
    and (s.buyer_company is null or s.buyer_company->>'representative_cpf'=private.customer_session_cpf(p_token));
  if not found or v_contract.status <> 'pending' then return jsonb_build_object('state','closed'); end if;
  select s.application_id,s.store_id into v_app,v_store from public.sales s where s.id=p_sale_id;
  if not v_contract.identity_required then return jsonb_build_object('state','not_required'); end if;
  v_context := private.contract_identity_context('session',p_token);
  select case when e.review_state='approved' and e.valid_until>now() then 'ready'
    when e.review_state='pending' and e.valid_until>now() then 'pending_review' else null end
  into v_state from private.contract_identity_verifications e
  where e.sale_id=p_sale_id and e.portal_link_id is null and e.context_sha256=v_context
    and e.template_version=v_contract.template_version and e.body_sha256=v_contract.body_sha256
    and e.consented_at>=v_contract.created_at
  order by e.consented_at desc limit 1;
  if v_state is not null then return jsonb_build_object('state',v_state); end if;
  select d.* into v_document from public.application_documents d
  where d.application_id=v_app and d.store_id=v_store and d.document_type='identity' and d.active
    and d.mime_type in ('image/jpeg','image/png')
  order by d.created_at desc limit 1;
  if not found then return jsonb_build_object('state','no_document'); end if;
  return jsonb_build_object('state','collect','application_id',v_app,'store_id',v_store,
    'document_id',v_document.id,'document_path',v_document.object_path,'document_mime',v_document.mime_type,
    'template_version',v_contract.template_version,'body_sha256',v_contract.body_sha256);
end;
$$;
revoke all on function public.customer_contract_face_capture_info(text,uuid) from public,anon,authenticated;
grant execute on function public.customer_contract_face_capture_info(text,uuid) to service_role;

create function public.submit_customer_contract_face_capture(
  p_token text,p_sale_id uuid,p_id uuid,p_document_sha256 text,p_frame_sha256 text[],p_consent boolean
) returns text language plpgsql security definer set search_path = '' as $$
declare v_info jsonb; v_contract public.sale_contracts; v_sale public.sales; v_customer public.customers;
  v_context text; v_nonce bytea; v_cpf text; v_hash text; v_index integer:=0;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_consent is distinct from true then return 'consent_required'; end if;
  if p_id is null or p_document_sha256 !~ '^[0-9a-f]{64}$' or coalesce(cardinality(p_frame_sha256),0)<>3
    or array_position(p_frame_sha256,null) is not null
    or array_to_string(p_frame_sha256,',') !~ '^[0-9a-f]{64}(,[0-9a-f]{64}){2}$'
    or (select count(distinct h) from unnest(p_frame_sha256) as frames(h))<2 then return 'invalid'; end if;
  v_info:=public.customer_contract_face_capture_info(p_token,p_sale_id);
  if v_info->>'state' <> 'collect' then return coalesce(v_info->>'state','closed'); end if;
  if not exists(select 1 from storage.objects where bucket_id='contract-identity' and name=p_id||'/document'
      and user_metadata->>'sha256'=p_document_sha256) then return 'invalid'; end if;
  foreach v_hash in array p_frame_sha256 loop
    if not exists(select 1 from storage.objects where bucket_id='contract-identity' and name=p_id||'/frame-'||v_index
       and user_metadata->>'sha256'=v_hash) then return 'invalid'; end if;
    v_index:=v_index+1;
  end loop;
  select * into v_sale from public.sales where id=p_sale_id and status='active' for update;
  select * into v_contract from public.sale_contracts where sale_id=p_sale_id and status='pending' and identity_required for update;
  if not found then return 'closed'; end if;
  select c.* into strict v_customer from public.customers c join public.applications a on a.customer_id=c.id where a.id=v_sale.application_id;
  v_cpf:=case when v_sale.buyer_company is null then v_customer.cpf else v_sale.buyer_company->>'representative_cpf' end;
  if private.customer_session_cpf(p_token) is distinct from v_cpf then return 'invalid_session'; end if;
  if exists(select 1 from private.contract_identity_verifications e where e.sale_id=p_sale_id and e.portal_link_id is null
    and e.context_sha256=private.contract_identity_context('session',p_token) and e.frame_sha256 && p_frame_sha256) then return 'duplicate'; end if;
  v_context:=private.contract_identity_context('session',p_token); v_nonce:=extensions.gen_random_bytes(32);
  insert into private.contract_identity_verifications(id,sale_id,template_version,body_sha256,signer_id,signer_nonce,signer_binding,
    document_type,document_sha256,selfie_sha256,frame_sha256,consent_version,consented_at,context_sha256,review_state,valid_until)
  values(p_id,p_sale_id,v_contract.template_version,v_contract.body_sha256,v_customer.id,v_nonce,
    extensions.hmac(convert_to(v_cpf,'UTF8'),v_nonce,'sha256'),'rg',p_document_sha256,p_frame_sha256[1],p_frame_sha256,
    5,now(),v_context,'pending',now()+interval '72 hours');
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_sale.store_id,v_sale.application_id,null,'contract.identity_submitted',
    jsonb_build_object('capture_id',p_id,'sale_id',p_sale_id,'version',v_contract.template_version,'source','application_identity_document'));
  return 'submitted';
end;
$$;
revoke all on function public.submit_customer_contract_face_capture(text,uuid,uuid,text,text[],boolean) from public,anon,authenticated;
grant execute on function public.submit_customer_contract_face_capture(text,uuid,uuid,text,text[],boolean) to service_role;

create function public.record_customer_contract_face_result(p_id uuid,p_face text,p_spoof text,p_evidence jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare v_review record; v_approved boolean;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_face is null or p_spoof is null or p_face not in ('verified','failed','inconclusive','unavailable') or p_spoof not in ('no_signal','suspect','inconclusive','unavailable')
    or p_evidence is null or jsonb_typeof(p_evidence)<>'object' or pg_column_size(p_evidence)>4000 then raise exception 'invalid evidence' using errcode='22023'; end if;
  select e.id,e.sale_id,s.store_id,s.application_id into v_review from private.contract_identity_verifications e
    join public.sales s on s.id=e.sale_id and s.status='active'
    join public.sale_contracts sc on sc.sale_id=s.id and sc.status='pending' and sc.identity_required
      and sc.template_version=e.template_version and sc.body_sha256=e.body_sha256
    where e.id=p_id and e.consent_version=5 and e.review_state='pending' and e.portal_link_id is null and e.valid_until>now();
  if not found then return 'closed'; end if;
  perform 1 from public.sales where id=v_review.sale_id and status='active' for update;
  if not found then return 'closed'; end if;
  perform 1 from public.sale_contracts where sale_id=v_review.sale_id and status='pending' and identity_required for update;
  if not found then return 'closed'; end if;
  select e.id,e.sale_id,s.store_id,s.application_id into v_review from private.contract_identity_verifications e
    join public.sales s on s.id=e.sale_id and s.status='active'
    join public.sale_contracts sc on sc.sale_id=s.id and sc.status='pending' and sc.identity_required
      and sc.template_version=e.template_version and sc.body_sha256=e.body_sha256
    where e.id=p_id and e.consent_version=5 and e.review_state='pending' and e.portal_link_id is null and e.valid_until>now();
  if not found then return 'closed'; end if;
  v_approved:=p_face='verified' and p_spoof='no_signal';
  if v_approved then
    update private.contract_identity_verifications set review_state='approved',reviewed_at=now(),review_reason='Conferência facial compatível e sem sinal de fraude.',verified_at=now()
    where id=p_id and review_state='pending';
    if not found then return 'closed'; end if;
  end if;
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_review.store_id,v_review.application_id,null,'contract.identity_auto_checked',
    jsonb_build_object('capture_id',p_id,'sale_id',v_review.sale_id,'face',p_face,'spoof',p_spoof,'approved',v_approved,'evidence',p_evidence));
  if v_approved then
    insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
    values(v_review.store_id,v_review.application_id,null,'contract.identity_reviewed',jsonb_build_object('capture_id',p_id,'sale_id',v_review.sale_id,'decision','approved','automatic',true));
    return 'approved';
  end if;
  return 'pending';
end;
$$;
revoke all on function public.record_customer_contract_face_result(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.record_customer_contract_face_result(uuid,text,text,jsonb) to service_role;

-- Include authenticated customer-session captures in the existing operator review queue.
create or replace function private.active_contract_identity_reviews()
returns table(id uuid,sale_id uuid,store_id uuid,application_id uuid,signer_name text,signer_cpf text,
  document_type text,has_back boolean,consented_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select e.id,s.id,s.store_id,s.application_id,coalesce(s.buyer_company->>'representative_name',c.full_name),
    case when s.buyer_company is null then c.cpf else s.buyer_company->>'representative_cpf' end,
    e.document_type,e.document_back_sha256 is not null,e.consented_at
  from private.contract_identity_verifications e
  left join public.customer_portal_links l on l.id=e.portal_link_id and l.sale_id=e.sale_id
  join public.sales s on s.id=e.sale_id and s.status='active'
  join public.sale_contracts sc on sc.sale_id=s.id and sc.status='pending' and sc.identity_required
    and sc.template_version=e.template_version and sc.body_sha256=e.body_sha256 and sc.created_at<=e.consented_at
  join public.applications a on a.id=s.application_id
  join public.customers c on c.id=a.customer_id and c.id=e.signer_id
  where e.review_state='pending' and e.valid_until>now()
    and ((e.portal_link_id is null and e.context_sha256 is not null) or
      (l.id is not null and l.revoked_at is null and l.expires_at>now()))
    and e.signer_binding=extensions.hmac(convert_to(
      case when s.buyer_company is null then c.cpf else s.buyer_company->>'representative_cpf' end,'UTF8'),e.signer_nonce,'sha256');
$$;
revoke all on function private.active_contract_identity_reviews() from public,anon,authenticated,service_role;

notify pgrst,'reload schema';
