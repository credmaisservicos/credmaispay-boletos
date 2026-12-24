CREATE OR REPLACE FUNCTION private.reserve_manual_payment_writeoff_unchecked(p_kind text, p_id uuid, p_paid_on date, p_received_cents bigint) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_sale_id uuid; v_installment public.installments;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_kind='installment' then
    select sale_id into v_sale_id from public.installments where id=p_id;
    if found then
      -- Match register_installment_boleto: sale first, then installment, so the reservation and registration serialize.
      perform 1 from public.sales where id=v_sale_id for update;
      if found then
        select * into v_installment from public.installments where id=p_id for update;
        if found and v_installment.sale_id=v_sale_id
          and (v_installment.boleto_url is not null or v_installment.digitable_line is not null)
          and coalesce(v_installment.provider_charge_id,'') not like 'asaas:%' then
          raise exception 'manual boleto without a tracked Asaas charge' using errcode='22023';
        end if;
      end if;
    end if;
  end if;
  return private.reserve_manual_payment_writeoff_before_manual_boleto_guard(p_kind,p_id,p_paid_on,p_received_cents);
end;
$$;
