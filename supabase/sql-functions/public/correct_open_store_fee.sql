CREATE OR REPLACE FUNCTION public.correct_open_store_fee(p_id uuid, p_amount_cents bigint, p_due_on date, p_previous_amount bigint, p_previous_due_on date, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_fee public.store_fees;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if p_amount_cents is null or p_amount_cents not between 1 and 99999999999 or p_due_on is null
    or p_due_on < (now() at time zone 'America/Sao_Paulo')::date - 365 or p_due_on > (now() at time zone 'America/Sao_Paulo')::date + 730
    or length(trim(coalesce(p_reason, ''))) not between 3 and 300 then raise exception 'invalid fee' using errcode = '22023'; end if;
  select * into v_fee from public.store_fees where id = p_id for update;
  if not found or v_fee.status <> 'open' or v_fee.amount_cents is distinct from p_previous_amount or v_fee.due_on is distinct from p_previous_due_on
    or (v_fee.amount_cents = p_amount_cents and v_fee.due_on = p_due_on) then raise exception 'fee changed or not open' using errcode = '22023'; end if;
  -- Expiration alone does not prove the bank can no longer settle this charge. Never detach its ID.
  if v_fee.charge_id is not null or v_fee.boleto_url is not null or v_fee.pix_copy_paste is not null or v_fee.charge_requested_at is not null then raise exception 'bank charge requires substitution procedure' using errcode = '22023'; end if;
  update public.store_fees set amount_cents = p_amount_cents, due_on = p_due_on where id = p_id;
  insert into public.audit_events(store_id, actor_id, event_type, details)
  values(v_fee.store_id, (select auth.uid()), 'fee.corrected', jsonb_build_object('fee_id', p_id, 'previous_amount_cents', v_fee.amount_cents,
    'previous_due_on', v_fee.due_on, 'amount_cents', p_amount_cents, 'due_on', p_due_on, 'reason', trim(p_reason)));
end $$;
