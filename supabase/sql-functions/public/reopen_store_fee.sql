CREATE OR REPLACE FUNCTION public.reopen_store_fee(p_fee_id uuid, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_fee public.store_fees;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_fee from public.store_fees where id = p_fee_id for update;
  if not found then raise exception 'fee not found' using errcode = 'P0002'; end if;
  if v_fee.status <> 'paid' or v_fee.paid_method is distinct from 'manual' then
    raise exception 'only a fee paid manually can be reopened' using errcode = '22023';
  end if;
  update public.store_fees set status = 'open', paid_at = null, paid_method = null, note = null where id = v_fee.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_fee.store_id, (select auth.uid()), 'fee.reopened', jsonb_build_object('fee_id', v_fee.id, 'reference_month', v_fee.reference_month,
    'amount_cents', v_fee.amount_cents, 'paid_at', v_fee.paid_at, 'note', v_fee.note, 'reason', trim(p_reason)));
end $$;
