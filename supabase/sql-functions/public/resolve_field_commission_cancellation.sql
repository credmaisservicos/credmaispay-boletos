CREATE OR REPLACE FUNCTION public.resolve_field_commission_cancellation(p_id uuid, p_outcome text, p_note text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_sale public.sales; v_commission public.field_commissions;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  if coalesce(p_outcome,'') not in ('review','retain','recovery_due','recovered')
    or length(btrim(coalesce(p_note,''))) not between 3 and 300 then
    raise exception 'invalid commission decision' using errcode='22023';
  end if;
  select s.* into v_sale from public.sales s join public.field_commissions c on c.sale_id=s.id where c.id=p_id for update of s;
  if not found or v_sale.status<>'cancelled' then raise exception 'cancelled sale required' using errcode='22023'; end if;
  select * into v_commission from public.field_commissions where id=p_id and sale_id=v_sale.id and status='paid' for update;
  if not found or v_commission.recovery_status is null then raise exception 'commission unavailable' using errcode='22023'; end if;
  update public.field_commissions set recovery_status=p_outcome where id=v_commission.id;
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_sale.store_id,v_sale.application_id,(select auth.uid()),'field.commission_cancellation_resolved',
    jsonb_build_object('commission_id',v_commission.id,'previous',v_commission.recovery_status,
      'outcome',p_outcome,'amount_cents',v_commission.amount_cents,'note',btrim(p_note)));
end;
$$;
