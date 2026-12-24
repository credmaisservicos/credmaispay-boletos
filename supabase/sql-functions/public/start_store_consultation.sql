CREATE OR REPLACE FUNCTION public.start_store_consultation(p_document text, p_items text[], p_cep text, p_consent boolean, p_fresh boolean DEFAULT false) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.store_can('consultas')) then raise exception 'store access required' using errcode = '42501'; end if;
  return private.start_store_consultation(p_document, p_items, p_cep, p_consent, p_fresh);
end; $$;

CREATE OR REPLACE FUNCTION public.start_store_consultation(p_request_nonce uuid, p_document text, p_items text[], p_cep text, p_consent boolean, p_fresh boolean DEFAULT false) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_id uuid; v_existing uuid;
begin
  if not (select private.store_can('consultas_fazer')) then raise exception 'store access required' using errcode = '42501'; end if;
  v_existing := private.claim_bureau_consultation_request(p_request_nonce, 'store', jsonb_build_object(
    'store_id', (select private.current_store_id()), 'document', p_document, 'items', p_items, 'cep', p_cep, 'consent', p_consent, 'fresh', p_fresh
  ));
  if v_existing is not null then return v_existing; end if;
  v_id := public.start_store_consultation(p_document, p_items, p_cep, p_consent, p_fresh);
  perform private.finish_bureau_consultation_request(p_request_nonce, v_id);
  return v_id;
end; $$;
