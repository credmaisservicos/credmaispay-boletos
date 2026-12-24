CREATE OR REPLACE FUNCTION public.reserve_installment_boleto(p_installment_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_sale_id uuid; v_sale public.sales; v_item public.installments; v_claim uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select sale_id into v_sale_id from public.installments where id=p_installment_id;
  if not found then return jsonb_build_object('unavailable',true); end if;
  select * into v_sale from public.sales where id=v_sale_id for update;
  if not found then return jsonb_build_object('unavailable',true); end if;
  select * into v_item from public.installments where id=p_installment_id for update;
  if not found or v_item.sale_id is distinct from v_sale.id then return jsonb_build_object('unavailable',true); end if;
  delete from public.sale_payment_creations where sale_id=v_sale.id and expires_at<=now();
  if exists(select 1 from public.sale_payment_creations c where c.sale_id=v_sale.id) then return jsonb_build_object('busy',true); end if;
  if v_sale.status<>'active' or v_item.status in ('paid','cancelled') or v_item.agreement_id is not null
    or exists(select 1 from public.customer_requests r where r.sale_id=v_sale.id and r.kind='comprovante' and r.status='open')
    or exists(select 1 from public.installment_bundles b where b.sale_id=v_sale.id and b.status='open'
      and b.charge_expires_at>now() and v_item.id=any(b.installment_ids))
    or (v_item.boleto_url is not null and coalesce(v_item.provider_charge_id,'') not like 'asaas:%')
    or (v_item.provider_charge_id is not null and v_item.pix_copy_paste is null and v_item.boleto_url is null)
    or (v_item.pix_copy_paste is not null and v_item.pix_expires_at>now()) then
    return jsonb_build_object('unavailable',true);
  end if;
  insert into public.sale_payment_creations(sale_id,kind,installment_id,expires_at)
  values(v_sale.id,'boleto',v_item.id,now()+interval '10 minutes') returning reservation_id into v_claim;
  return jsonb_build_object('reservation_id',v_claim);
end;
$$;
