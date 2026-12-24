CREATE OR REPLACE FUNCTION public.register_installment_boleto(p_installment_id uuid, p_boleto_url text, p_digitable_line text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_sale_id uuid; v_sale public.sales; v_installment public.installments; v_application_id uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode='42501'; end if;
  if p_boleto_url is null or p_boleto_url !~ '^https://[^[:space:]]+$' or length(p_boleto_url)>2048 or length(coalesce(p_digitable_line,''))>120 then
    raise exception 'invalid boleto details' using errcode='22023';
  end if;
  select sale_id into v_sale_id from public.installments where id=p_installment_id;
  if not found then raise exception 'installment not found' using errcode='P0002'; end if;
  select * into v_sale from public.sales where id=v_sale_id for update;
  if not found then raise exception 'sale not found' using errcode='P0002'; end if;
  select * into v_installment from public.installments where id=p_installment_id for update;
  if exists(select 1 from public.sale_payment_creations c where c.sale_id=v_sale.id and c.expires_at>now()) then
    raise exception 'payment creation in progress' using errcode='22023';
  end if;
  if v_installment.status not in ('scheduled','overdue','failed') or v_installment.boleto_url is not null or v_installment.digitable_line is not null
    or v_installment.provider_charge_id is not null or v_installment.pix_copy_paste is not null
    or exists(select 1 from public.installment_bundles b where b.sale_id=v_sale.id and b.status='open'
      and b.charge_expires_at>now() and v_installment.id=any(b.installment_ids))
    or exists(select 1 from public.customer_requests r where r.sale_id=v_sale.id and r.kind='comprovante' and r.status='open') then
    raise exception 'installment already has a payment or cannot issue a boleto' using errcode='22023';
  end if;
  update public.installments set status=case when v_installment.status='overdue' then 'overdue' else 'issued' end,
    boleto_url=p_boleto_url,digitable_line=nullif(trim(p_digitable_line),''),issued_at=now() where id=v_installment.id;
  select application_id into v_application_id from public.sales where id=v_installment.sale_id and store_id=v_installment.store_id;
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_installment.store_id,v_application_id,(select auth.uid()),'boleto.registered',
    jsonb_build_object('installment_id',v_installment.id,'installment_number',v_installment.installment_number,'registered_by','operator'));
end;
$_$;
