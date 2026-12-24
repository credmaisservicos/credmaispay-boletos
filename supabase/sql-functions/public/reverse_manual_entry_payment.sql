CREATE OR REPLACE FUNCTION public.reverse_manual_entry_payment(p_sale_id uuid, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_sale public.sales;
  v_reason text := trim(coalesce(p_reason, ''));
  v_payouts jsonb;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(v_reason) < 3 or length(v_reason) > 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
  if v_sale.entry_status <> 'paid' then raise exception 'entry is not paid' using errcode = '22023'; end if;
  if v_sale.entry_paid_method is distinct from 'manual' then
    raise exception 'only a manual payment can be reversed' using errcode = '22023';
  end if;
  if v_sale.status = 'cancelled' then raise exception 'sale is cancelled' using errcode = '22023'; end if;

  v_payouts := private.cancel_unsent_payouts(null, v_sale.id, v_reason);
  update public.sales set entry_status = 'pending', entry_paid_at = null, entry_paid_method = null where id = v_sale.id;

  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'entry.payment_reversed',
    jsonb_build_object('sale_id', v_sale.id, 'entry_cents', v_sale.entry_cents, 'paid_at', v_sale.entry_paid_at,
      'payouts', v_payouts, 'reason', v_reason));
end $$;
