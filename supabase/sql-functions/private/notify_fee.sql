CREATE OR REPLACE FUNCTION private.notify_fee() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.notify_store(new.store_id, 'fee.created', '/loja/mensalidade', null,
    jsonb_build_object('kind', new.kind, 'amount_cents', new.amount_cents, 'due_on', new.due_on));
  return new;
end;
$$;
