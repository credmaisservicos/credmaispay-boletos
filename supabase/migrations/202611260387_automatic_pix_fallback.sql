create function public.attach_automatic_pix_fallback(p_operation uuid,p_authorization text,p_instruction text,
  p_remote_id text,p_amount_cents bigint,p_code text,p_expiry timestamptz)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_operation public.asaas_operations;
  v_item public.installments;
  v_sale public.sales;
  v_charge text;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_expected bigint;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if coalesce(p_authorization,'') !~ '^[A-Za-z0-9_-]{1,120}$' or coalesce(p_instruction,'') !~ '^[A-Za-z0-9_-]{1,120}$'
    or coalesce(p_remote_id,'') !~ '^pay_[A-Za-z0-9_-]{1,80}$' or length(coalesce(p_code,'')) not between 1 and 1000
    or p_expiry is null or not isfinite(p_expiry) or p_expiry<=now() or p_amount_cents is null or p_amount_cents<=0 then
    raise exception 'invalid automatic Pix evidence' using errcode='22023';
  end if;

  select * into v_operation from public.asaas_operations where id=p_operation and kind='charge' and billing_type='PIX'
    and state='created' and remote_id=p_remote_id and target_reference ~ '^installment:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and split_part(operation_key,':',1)='pix-automatico-'||split_part(target_reference,':',2);
  if not found then return 'charge_unavailable'; end if;
  v_charge := 'asaas:'||v_operation.environment||':'||p_remote_id;
  select s.* into v_sale from public.sales s join public.installments i on i.sale_id=s.id
  where i.id=split_part(v_operation.target_reference,':',2)::uuid and s.store_id=v_operation.store_id for update of s;
  if not found or v_sale.status<>'active' or v_sale.entry_status not in ('paid','not_required')
    or not private.sale_contract_payment_allowed(v_sale.id) then return 'charge_unavailable'; end if;
  select * into v_item from public.installments i where i.id=split_part(v_operation.target_reference,':',2)::uuid for update;
  if not found or v_item.store_id<>v_operation.store_id or v_item.status in ('paid','cancelled') or v_item.agreement_id is not null
    or v_item.due_on>=v_today or v_item.provider_charge_id is distinct from v_charge or v_item.boleto_url is not null
    or not exists(select 1 from public.asaas_operations o where o.id=p_operation and o.state='created' and o.remote_id=p_remote_id)
    or not exists(select 1 from public.pix_automatic_authorizations a where a.sale_id=v_sale.id and a.store_id=v_sale.store_id
      and a.environment=v_operation.environment and a.remote_id=p_authorization and a.customer_id=v_operation.customer_id)
    or exists(select 1 from public.sale_payment_creations c where c.sale_id=v_sale.id and c.expires_at>now())
    or exists(select 1 from public.customer_requests r where r.sale_id=v_sale.id and r.kind='comprovante' and r.status='open') then
    return 'charge_unavailable';
  end if;

  v_expected := v_item.amount_cents+private.late_charges_cents(v_sale.id,v_item.amount_cents,v_item.due_on,v_today);
  if v_sale.late_fee_bps is null or v_sale.late_interest_monthly_bps is null or p_amount_cents is distinct from v_expected then
    return 'amount_changed';
  end if;
  if v_item.pix_copy_paste is not null and v_item.pix_expires_at>now() then return 'ready'; end if;
  if v_sale.late_interest_monthly_bps>0 then
    p_expiry := least(p_expiry,(v_today+1)::timestamp at time zone 'America/Sao_Paulo');
  end if;
  update public.installments set pix_copy_paste=p_code,pix_expires_at=p_expiry,status='overdue',issued_at=coalesce(issued_at,now()) where id=v_item.id;
  insert into public.audit_events(store_id,application_id,event_type,details)
  values(v_sale.store_id,v_sale.application_id,'installment.pix_automatic_fallback',
    jsonb_build_object('installment_id',v_item.id,'instruction_id',p_instruction,'amount_cents',p_amount_cents));
  return 'ready';
end $$;

revoke all on function public.attach_automatic_pix_fallback(uuid,text,text,text,bigint,text,timestamptz) from public,anon,authenticated;
grant execute on function public.attach_automatic_pix_fallback(uuid,text,text,text,bigint,text,timestamptz) to service_role;
