CREATE OR REPLACE FUNCTION private.notice_payout_completed() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_application uuid;
begin
  if new.status <> 'completed' or old.status = 'completed' then return new; end if;
  if tg_table_name = 'store_payouts' then
    -- Payouts of a grouped transfer are announced once, by the transfer.
    if new.batch_id is not null then return new; end if;
    select application_id into v_application from public.sales where id = new.sale_id;
    insert into public.store_payout_notices (store_id, payout_id, amount_cents) values (new.store_id, new.id, new.amount_cents) on conflict do nothing;
    perform private.notify_store(new.store_id, 'payout.completed', '/loja/repasses', v_application,
      jsonb_build_object('amount_cents', new.amount_cents, 'count', 1));
  else
    insert into public.store_payout_notices (store_id, batch_id, amount_cents, payout_count)
    values (new.store_id, new.id, new.amount_cents, new.payout_count) on conflict do nothing;
    perform private.notify_store(new.store_id, 'payout.completed', '/loja/repasses', null,
      jsonb_build_object('amount_cents', new.amount_cents, 'count', new.payout_count));
  end if;
  return new;
end;
$$;
