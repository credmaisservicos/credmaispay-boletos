CREATE OR REPLACE FUNCTION private.notify_agreement() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_application uuid;
begin
  select application_id into v_application from public.sales where id = new.sale_id;
  perform private.notify_store(new.store_id, 'agreement.created', '/loja/solicitacoes/' || v_application, v_application,
    jsonb_build_object('agreement_id', new.id));
  return new;
end;
$$;
