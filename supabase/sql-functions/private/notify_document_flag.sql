CREATE OR REPLACE FUNCTION private.notify_document_flag() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.notify_store(new.store_id, 'document.flagged', '/loja/solicitacoes/' || new.application_id, new.application_id, jsonb_build_object('issue', new.issue));
  return new;
end; $$;
