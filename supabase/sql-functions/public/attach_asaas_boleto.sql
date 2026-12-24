CREATE OR REPLACE FUNCTION public.attach_asaas_boleto(p_kind text, p_id uuid, p_charge text, p_url text, p_line text, p_amount bigint, p_copy text, p_expiry timestamp with time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_store uuid; v_current text; v_amount bigint; v_sale_id uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_charge !~ '^asaas:(production|sandbox):pay_[A-Za-z0-9_-]+$' or p_url !~ '^https://' or length(p_url)>2048 or length(coalesce(p_line,''))>120 or p_amount is null or p_amount<=0 then
    raise exception 'invalid boleto' using errcode='22023';
  end if;
  if p_kind='installment' then
    select sale_id into v_sale_id from public.installments where id=p_id;
    if not found then raise exception 'installment not found' using errcode='P0002'; end if;
    perform 1 from public.sales where id=v_sale_id for update;
    select i.store_id,i.provider_charge_id,i.amount_cents into v_store,v_current,v_amount from public.installments i
      join public.sales s on s.id=i.sale_id where i.id=p_id and i.status not in ('paid','cancelled') and i.agreement_id is null and s.status='active' for update of i;
    if exists(select 1 from public.sale_payment_creations c where c.sale_id=v_sale_id and c.expires_at>now()) then
      raise exception 'payment creation in progress' using errcode='22023';
    end if;
    if exists(select 1 from public.customer_requests r where r.sale_id=v_sale_id and r.kind='comprovante' and r.status='open') then
      raise exception 'payment proof is under review' using errcode='22023';
    end if;
    if exists(select 1 from public.installment_bundles b where b.sale_id=v_sale_id and b.status='open'
      and b.charge_expires_at>now() and p_id=any(b.installment_ids)) then
      raise exception 'installment bundle is active' using errcode='22023';
    end if;
  elsif p_kind='agreement_installment' then
    select i.store_id,i.pix_charge_id,i.amount_cents into v_store,v_current,v_amount from public.agreement_installments i
      join public.agreements a on a.id=i.agreement_id join public.sales s on s.id=a.sale_id
      where i.id=p_id and i.status='open' and a.status='active' and s.status='active' for update of i;
  elsif p_kind='fee' then
    select store_id,charge_id,amount_cents into v_store,v_current,v_amount from public.store_fees where id=p_id and status='open' for update;
  else raise exception 'invalid kind' using errcode='22023'; end if;
  if v_store is null or p_amount<v_amount then raise exception 'debt changed' using errcode='22023'; end if;
  if v_current is not null and v_current<>p_charge and not exists(
    select 1 from public.asaas_operations where remote_id=split_part(v_current,':',3) and environment=split_part(v_current,':',2) and kind='charge'
      and store_id=v_store and target_reference=p_kind||':'||p_id::text and state='closed' and v_current like 'asaas:%'
  ) then raise exception 'previous charge cancellation not verified' using errcode='22023'; end if;
  if not exists(select 1 from public.asaas_operations where remote_id=split_part(p_charge,':',3) and environment=split_part(p_charge,':',2)
    and kind='charge' and store_id=v_store and billing_type='BOLETO' and amount_cents=p_amount and state='created') then raise exception 'unverified Asaas charge' using errcode='22023'; end if;
  perform private.remember_bank_charge(p_charge,p_kind,p_id,v_store,p_amount,p_expiry);
  if p_kind='installment' then
    update public.installments set provider_charge_id=p_charge,boleto_url=p_url,digitable_line=p_line,status='issued',issued_at=coalesce(issued_at,now()),pix_copy_paste=p_copy,pix_expires_at=p_expiry where id=p_id;
  elsif p_kind='agreement_installment' then
    update public.agreement_installments set pix_charge_id=p_charge,boleto_url=p_url,digitable_line=p_line,pix_copy_paste=p_copy,pix_expires_at=p_expiry where id=p_id;
  else
    update public.store_fees set charge_id=p_charge,boleto_url=p_url,digitable_line=p_line,pix_copy_paste=p_copy,charge_expires_at=p_expiry where id=p_id;
  end if;
end;
$_$;
