CREATE OR REPLACE FUNCTION private.notify_sale_cancelled() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    perform private.notify_store(new.store_id, 'sale.cancelled', '/loja/solicitacoes/' || new.application_id, new.application_id, '{}'::jsonb);
  end if;
  return new;
end;
$$;
