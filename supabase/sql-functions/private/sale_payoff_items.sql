CREATE OR REPLACE FUNCTION private.sale_payoff_items(p_sale_id uuid, p_on date) RETURNS TABLE(installment_id uuid, installment_number integer, due_on date, amount_cents bigint, late_charges_cents bigint, discount_cents bigint, pay_cents bigint)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select x.id,x.installment_number,x.due_on,x.amount_cents,x.late,x.discount,x.amount_cents+x.late-x.discount
  from (
    select i.id,i.installment_number,i.due_on,i.amount_cents,
      case when i.due_on<p_on then private.late_charges_cents(i.sale_id,i.amount_cents,i.due_on,p_on) else 0 end as late,
      case when i.due_on>p_on then greatest(i.amount_cents-(r.upto_cents-r.before_cents),0) else 0 end as discount
    from public.installments i cross join lateral private.installment_principal_range(i.id) r
    where i.sale_id=p_sale_id and i.status not in ('paid','cancelled') and i.agreement_id is null
      and not exists(select 1 from public.installments x where x.sale_id=p_sale_id and x.status not in ('paid','cancelled')
        and x.agreement_id is null and x.due_on>p_on and x.contract_amount_cents>x.amount_cents)
  ) x order by x.installment_number;
$$;
