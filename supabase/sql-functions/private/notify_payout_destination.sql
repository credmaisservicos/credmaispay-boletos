CREATE OR REPLACE FUNCTION private.notify_payout_destination() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.payout_destination is distinct from old.payout_destination or new.payout_method is distinct from old.payout_method then
    perform private.notify_operators(new.id, 'store.payout_changed', '/operador/lojas/' || new.id, null, jsonb_build_object('store', new.name));
    perform private.notify_store(new.id, 'store.payout_changed', '/loja/repasses', null, jsonb_build_object('store', new.name));
  end if;
  return new;
end; $$;
