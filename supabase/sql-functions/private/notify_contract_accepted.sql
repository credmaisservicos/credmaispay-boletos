CREATE OR REPLACE FUNCTION private.notify_contract_accepted() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_application uuid;
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted' then
    select application_id into v_application from public.sales where id = new.sale_id;
    perform private.notify_store(new.store_id, 'contract.accepted', '/loja/solicitacoes/' || v_application, v_application, '{}'::jsonb);
    perform private.notify_operators(new.store_id, 'contract.accepted', '/operador/solicitacoes/' || v_application, v_application, '{}'::jsonb);
  end if;
  return new;
end; $$;
