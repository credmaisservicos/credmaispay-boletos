-- requires: store-delivery-isolation.sql
-- Customer-app facial capture reuses the ficha document, remains session-scoped, and gates signing until approved.
do $$
declare
  v_sale uuid:=current_setting('qa.delivery.sale_a')::uuid;
  v_other_sale uuid:=current_setting('qa.delivery.sale_b')::uuid;
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_app uuid:=current_setting('qa.delivery.app_a')::uuid;
  v_customer uuid:=current_setting('qa.delivery.customer_a')::uuid;
  v_user uuid:=current_setting('qa.delivery.user_a')::uuid;
  v_token text:=translate(rtrim(encode(extensions.gen_random_bytes(32),'base64'),'='),'+/','-_');
  v_other_token text:=translate(rtrim(encode(extensions.gen_random_bytes(32),'base64'),'='),'+/','-_');
  v_contract public.sale_contracts;
  v_capture uuid:=gen_random_uuid();
  v_pdf_path text;
  v_pdf_sha text:=repeat('f',64);
  v_state jsonb;
  v_frames text[]:=array[repeat('1',64),repeat('2',64),repeat('3',64)];
begin
  if has_function_privilege('anon','public.customer_contract_face_capture_info(text,uuid)','execute')
    or has_function_privilege('authenticated','public.submit_customer_contract_face_capture(text,uuid,uuid,text,text[],boolean)','execute')
    or has_function_privilege('anon','public.record_customer_contract_face_result(uuid,text,text,jsonb)','execute') then
    raise exception 'face-capture RPCs must remain service-role only';
  end if;
  insert into public.customer_sessions(cpf,token_hash) values
    ('19100000146',encode(extensions.digest(v_token,'sha256'),'hex')),
    ('19100000272',encode(extensions.digest(v_other_token,'sha256'),'hex'));
  update public.sale_contracts set identity_required=true where sale_id=v_sale and status='pending';
  select * into strict v_contract from public.sale_contracts where sale_id=v_sale;
  insert into public.application_documents(store_id,application_id,document_type,file_name,mime_type,file_size_bytes,object_path,uploaded_by)
  values(v_store,v_app,'identity','identity.jpg','image/jpeg',100,v_store||'/'||v_app||'/identity.jpg',v_user);
  insert into storage.objects(bucket_id,name) values('application-documents',v_store||'/'||v_app||'/identity.jpg');

  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  v_state:=public.customer_contract_face_capture_info(v_token,v_sale);
  if v_state->>'state' is distinct from 'collect' or v_state->>'document_id' is null then raise exception 'active ficha document was not found for the signer'; end if;
  if public.customer_contract_face_capture_info(v_other_token,v_sale)->>'state' is distinct from 'closed' then raise exception 'another customer accessed this purchase identity document'; end if;
  if public.customer_contract_face_capture_info(v_token,v_other_sale)->>'state' is distinct from 'closed' then raise exception 'session crossed into another customer purchase'; end if;

  insert into storage.objects(bucket_id,name,user_metadata)
  values('contract-identity',v_capture||'/document',jsonb_build_object('sha256',repeat('a',64))),
    ('contract-identity',v_capture||'/frame-0',jsonb_build_object('sha256',v_frames[1])),
    ('contract-identity',v_capture||'/frame-1',jsonb_build_object('sha256',v_frames[2])),
    ('contract-identity',v_capture||'/frame-2',jsonb_build_object('sha256',v_frames[3]));
  if public.submit_customer_contract_face_capture(v_token,v_sale,v_capture,repeat('a',64),v_frames,true) is distinct from 'submitted' then
    raise exception 'valid face-only capture was refused';
  end if;
  reset role;
  if not exists(select 1 from private.active_contract_identity_reviews() where id=v_capture and sale_id=v_sale) then
    raise exception 'customer-session capture was not added to the analyst queue';
  end if;
  set local role service_role;
  v_pdf_path:=v_sale||'/'||gen_random_uuid()||'.pdf';
  insert into storage.objects(bucket_id,name,user_metadata) values('sale-contracts',v_pdf_path,jsonb_build_object('sha256',v_pdf_sha));
  begin
    perform public.customer_accept_contract_with_evidence(v_token,v_sale,'Delivery A',v_contract.body_sha256,'','',true,now(),v_pdf_sha,v_pdf_path);
    raise exception 'pending facial verification allowed the contract to be accepted';
  exception when sqlstate 'P0I01' then null;
  end;
  if public.record_customer_contract_face_result(v_capture,'verified','no_signal','{"match":"compatible"}') <> 'approved' then
    raise exception 'matching face did not receive automatic approval';
  end if;
  if public.customer_accept_contract_with_evidence(v_token,v_sale,'Delivery A',v_contract.body_sha256,'','',true,now(),v_pdf_sha,v_pdf_path) <> 'accepted' then
    raise exception 'approved facial evidence did not release the contract';
  end if;
  reset role;
end $$;
