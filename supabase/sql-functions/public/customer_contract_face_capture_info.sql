CREATE OR REPLACE FUNCTION public.customer_contract_face_capture_info(p_token text, p_sale_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
