CREATE OR REPLACE FUNCTION public.adjust_store_credit(p_store_id uuid, p_amount_cents bigint, p_reason text) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_reason text := nullif(trim(coalesce(p_reason, '')), ''); v_balance bigint;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_amount_cents is null or p_amount_cents = 0 or abs(p_amount_cents) > 10000000 then raise exception 'valor_invalido' using errcode = '22023'; end if;
  if v_reason is null or length(v_reason) not between 3 and 300 then raise exception 'motivo_invalido' using errcode = '22023'; end if;
  if not exists (select 1 from public.stores where id = p_store_id) then raise exception 'store not found' using errcode = 'P0002'; end if;
  v_balance := private.store_credit_move(p_store_id, 'ajuste', p_amount_cents, null, null, v_reason, (select auth.uid()));
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), 'bureau.balance_adjusted', jsonb_build_object('amount_cents', p_amount_cents, 'reason', v_reason, 'balance_cents', v_balance));
  return v_balance;
end; $$;
