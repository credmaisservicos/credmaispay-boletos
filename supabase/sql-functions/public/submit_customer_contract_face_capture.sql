CREATE OR REPLACE FUNCTION public.submit_customer_contract_face_capture(p_token text, p_sale_id uuid, p_id uuid, p_document_sha256 text, p_frame_sha256 text[], p_consent boolean) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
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
$_$;
