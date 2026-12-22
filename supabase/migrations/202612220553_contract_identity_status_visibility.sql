-- Make the customer identity state explicit after its 72-hour review window,
-- expose that deadline to operators, and notify them when automation asks for review.

create or replace function public.customer_contract_face_capture_info(p_token text, p_sale_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_contract public.sale_contracts; v_app uuid; v_store uuid; v_document public.application_documents;
  v_context text; v_state text; v_previous text;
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
    when e.review_state='pending' and e.valid_until>now() then 'pending_review'
    when e.review_state in ('pending','approved') and e.valid_until<=now() then 'expired' else null end
  into v_state from private.contract_identity_verifications e
  where e.sale_id=p_sale_id and e.portal_link_id is null and e.context_sha256=v_context
    and e.template_version=v_contract.template_version and e.body_sha256=v_contract.body_sha256
    and e.consented_at>=v_contract.created_at
  order by e.consented_at desc limit 1;
  -- An expired review asks for a new capture: it goes on to the document like a first capture and says why.
  if v_state = 'expired' then v_previous := v_state; v_state := null; end if;
  if v_state is not null then return jsonb_build_object('state',v_state); end if;
  select d.* into v_document from public.application_documents d
  where d.application_id=v_app and d.store_id=v_store and d.document_type='identity' and d.active
    and d.mime_type in ('image/jpeg','image/png')
  order by d.created_at desc limit 1;
  if not found then return jsonb_build_object('state','no_document'); end if;
  return jsonb_build_object('state','collect','previous',v_previous,'application_id',v_app,'store_id',v_store,
    'document_id',v_document.id,'document_path',v_document.object_path,'document_mime',v_document.mime_type,
    'template_version',v_contract.template_version,'body_sha256',v_contract.body_sha256);
end;
$$;
revoke all on function public.customer_contract_face_capture_info(text,uuid) from public,anon,authenticated;
grant execute on function public.customer_contract_face_capture_info(text,uuid) to service_role;

create or replace function public.submit_customer_contract_face_capture(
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

drop function public.list_contract_identity_reviews();
create function public.list_contract_identity_reviews()
returns table(id uuid, signer_name text, signer_cpf text, document_type text, has_back boolean, consented_at timestamptz,
  store_name text, document_ocr_available boolean, valid_until timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.operator_can('credit')) then raise exception 'access denied' using errcode = '42501'; end if;
  return query select r.id, r.signer_name, r.signer_cpf, r.document_type, r.has_back, r.consented_at, st.name,
    e.consent_version=2 and e.document_ocr_reserved_at is null, e.valid_until
  from private.active_contract_identity_reviews() r join public.stores st on st.id = r.store_id
  join private.contract_identity_verifications e on e.id = r.id
  order by e.valid_until, r.consented_at, r.id limit 100;
end;
$$;
revoke all on function public.list_contract_identity_reviews() from public, anon, service_role;
grant execute on function public.list_contract_identity_reviews() to authenticated;

do $$
declare v_condition text;
begin
  select pg_get_expr(conbin,conrelid) into strict v_condition from pg_constraint
  where conrelid='public.user_notifications'::regclass and conname='user_notifications_event_type_check';
  alter table public.user_notifications drop constraint user_notifications_event_type_check;
  execute format('alter table public.user_notifications add constraint user_notifications_event_type_check check ((%s) or event_type=%L)',
    v_condition,'contract.identity_review');
end;
$$;

create or replace function private.notify_contract_identity_review()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_capture uuid; v_valid_until timestamptz;
begin
  if new.event_type = 'contract.identity_auto_checked'
    and new.details->>'approved' = 'false'
    and new.store_id is not null then
    begin v_capture := (new.details->>'capture_id')::uuid; exception when invalid_text_representation then v_capture := null; end;
    select e.valid_until into v_valid_until from private.contract_identity_verifications e where e.id=v_capture;
    perform private.notify_operators(new.store_id, 'contract.identity_review', '/operador/identidade', new.application_id,
      jsonb_build_object('capture_id', v_capture, 'valid_until', v_valid_until));
  end if;
  return new;
end;
$$;
revoke all on function private.notify_contract_identity_review() from public;
drop trigger if exists audit_events_notify_contract_identity_review on public.audit_events;
create trigger audit_events_notify_contract_identity_review after insert on public.audit_events
  for each row execute function private.notify_contract_identity_review();

notify pgrst, 'reload schema';
