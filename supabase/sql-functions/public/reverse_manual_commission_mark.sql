CREATE OR REPLACE FUNCTION public.reverse_manual_commission_mark(p_id uuid, p_paid_at timestamp with time zone, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.field_commissions; v_sale public.sales;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select s.* into v_sale from public.sales s join public.field_commissions c on c.sale_id = s.id where c.id = p_id for update of s;
  select * into v_row from public.field_commissions where id = p_id for update;
  if not found or v_row.status <> 'paid' or v_row.paid_at is distinct from p_paid_at then raise exception 'commission changed or not paid' using errcode = '22023'; end if;
  if v_row.recovery_status is not null then raise exception 'use the commission cancellation review' using errcode='22023'; end if;
  if v_row.paid_method is distinct from 'manual' then raise exception 'only a manual commission mark can be reversed' using errcode = '22023'; end if;
  -- Field commissions have no bank payout integration. This only undoes the operator's local mark.
  update public.field_commissions set status = case when v_sale.status = 'cancelled' then 'cancelled' else 'pending' end,
    paid_at = null, paid_by = null, paid_method = null where id = p_id;
  insert into public.audit_events(store_id, application_id, actor_id, event_type, details)
  values(v_sale.store_id, v_sale.application_id, (select auth.uid()), 'field.commission_mark_reversed',
    jsonb_build_object('commission_id', p_id, 'previous', to_jsonb(v_row), 'restored_status', case when v_sale.status = 'cancelled' then 'cancelled' else 'pending' end, 'reason', trim(p_reason), 'money_returned', false));
end $$;
