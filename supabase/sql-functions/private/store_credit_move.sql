CREATE OR REPLACE FUNCTION private.store_credit_move(p_store_id uuid, p_kind text, p_amount_cents bigint, p_consultation_id uuid, p_topup_id uuid, p_reason text, p_actor uuid) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_balance bigint; v_threshold bigint;
begin
  insert into public.store_credit_balances (store_id) values (p_store_id) on conflict (store_id) do nothing;
  select balance_cents, low_balance_cents into v_balance, v_threshold from public.store_credit_balances where store_id = p_store_id for update;
  if v_balance + p_amount_cents < 0 then raise exception 'saldo_insuficiente' using errcode = 'P0001'; end if;
  update public.store_credit_balances set balance_cents = v_balance + p_amount_cents, updated_at = now()
  where store_id = p_store_id returning balance_cents into v_balance;
  insert into public.store_credit_ledger (store_id, kind, amount_cents, balance_after_cents, consultation_id, topup_id, reason, created_by)
  values (p_store_id, p_kind, p_amount_cents, v_balance, p_consultation_id, p_topup_id, p_reason, p_actor);
  if p_amount_cents < 0 and v_threshold > 0 and v_balance < v_threshold and v_balance - p_amount_cents >= v_threshold then
    perform private.notify_store(p_store_id, 'credit.low_balance', '/loja/consultas', null,
      jsonb_build_object('balance_cents', v_balance, 'threshold_cents', v_threshold));
  end if;
  return v_balance;
end; $$;
