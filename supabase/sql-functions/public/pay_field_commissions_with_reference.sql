CREATE OR REPLACE FUNCTION public.pay_field_commissions_with_reference(p_agent_id uuid, p_expected_total_cents bigint, p_reference text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.field_commissions; v_sale public.sales; v_count integer:=0; v_total bigint:=0;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if coalesce(p_expected_total_cents,0)<=0 then raise exception 'confirmed total required' using errcode='22023'; end if;
  if length(btrim(coalesce(p_reference,''))) not between 3 and 130 then
    raise exception 'payment reference required' using errcode='22023';
  end if;
  perform 1 from public.platform_settings where singleton for share;
  for v_sale in select s.* from public.sales s where exists(
      select 1 from public.field_commissions c where c.sale_id=s.id and c.agent_id=p_agent_id and c.status='pending'
    ) order by s.id for update of s loop
    if private.field_commission_payable_at(v_sale.id)<=now() then
      for v_row in update public.field_commissions
        set status='paid',paid_method='manual',paid_at=now(),paid_by=(select auth.uid())
        where sale_id=v_sale.id and agent_id=p_agent_id and status='pending' returning *
      loop
        v_count:=v_count+1;
        v_total:=v_total+v_row.amount_cents;
        insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
        values(v_sale.store_id,v_sale.application_id,(select auth.uid()),'field.commission_marked_paid',
          jsonb_build_object('commission_id',v_row.id,'agent_id',v_row.agent_id,'amount_cents',v_row.amount_cents,'paid_method','manual','payment_reference',btrim(p_reference)));
      end loop;
    end if;
  end loop;
  if v_total<>p_expected_total_cents then raise exception 'payable commission total changed' using errcode='22023'; end if;
  return jsonb_build_object('count',v_count,'total_cents',v_total);
end;
$$;
