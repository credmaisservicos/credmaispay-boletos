CREATE OR REPLACE FUNCTION private.notify_payout() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_application uuid;
begin
  select application_id into v_application from public.sales where id = new.sale_id;
  if tg_op = 'INSERT' then
    perform private.notify_store(new.store_id, 'payout.created', '/loja/repasses', v_application,
      jsonb_build_object('amount_cents', new.amount_cents, 'source', new.source));
  elsif new.status = 'failed' and old.status is distinct from 'failed' then
    perform private.notify_operators(new.store_id, 'payout.failed', '/operador/repasses?filtro=falhas', v_application,
      jsonb_build_object('amount_cents', new.amount_cents, 'error', new.last_error_code));
  end if;
  return new;
end;
$$;
