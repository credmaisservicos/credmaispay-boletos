-- Keep a manually registered boleto exclusive from Pix, even when older payment
-- completion functions or customer target wrappers are reused.
create or replace function public.reserve_installment_pix(p_installment_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_sale_id uuid; v_sale public.sales; v_item public.installments; v_result jsonb; v_claim uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_amount bigint;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  select sale_id into v_sale_id from public.installments where id = p_installment_id;
  if not found then return jsonb_build_object('unavailable', true); end if;
  select * into v_sale from public.sales where id = v_sale_id for update;
  if not found then return jsonb_build_object('unavailable', true); end if;
  select * into v_item from public.installments where id = p_installment_id for update;
  if not found or v_item.sale_id is distinct from v_sale.id then
    return jsonb_build_object('unavailable', true);
  end if;

  -- An active payoff covers the whole sale. Reject before reusing an old Pix or
  -- reserving a new provider call, even if the lower-level completion guard changes.
  if exists (select 1 from public.sale_payoffs p
    where p.sale_id = v_sale.id and p.status = 'open' and p.charge_expires_at > now()) then
    return jsonb_build_object('unavailable', true);
  end if;

  -- Check the locked installment before reusing a Pix or reserving another provider call.
  if v_item.boleto_url is not null or v_item.digitable_line is not null then
    return jsonb_build_object('unavailable', true);
  end if;
  v_result := public.complete_installment_pix('installment', p_installment_id);
  if v_result is not null then return v_result; end if;
  delete from public.sale_payment_creations where sale_id = v_sale.id and expires_at <= now();
  if exists (select 1 from public.sale_payment_creations c where c.sale_id = v_sale.id) then
    return jsonb_build_object('busy', true);
  end if;
  if v_sale.status <> 'active' or v_item.status in ('paid','cancelled') or v_item.agreement_id is not null then
    return jsonb_build_object('unavailable', true);
  end if;
  v_amount := v_item.amount_cents + case when v_item.due_on < v_today
    then private.late_charges_cents(v_item.amount_cents, v_item.due_on, v_today) else 0 end;
  insert into public.sale_payment_creations(sale_id,kind,installment_id,expires_at)
  values(v_sale.id,'installment',v_item.id,now()+interval '10 minutes') returning reservation_id into v_claim;
  return jsonb_build_object('reservation_id',v_claim,'amount_cents',v_amount,'previous_charge_id',v_item.provider_charge_id);
end;
$$;
revoke all on function public.reserve_installment_pix(uuid) from public, anon, authenticated;
grant execute on function public.reserve_installment_pix(uuid) to service_role;

-- Keep payment-proof and contract gates from 202611220238/202611220243, then
-- exclude agreement installments that already carry manual boleto data.
alter function public.customer_agreement_pix_target(text, uuid, integer) set schema private;
alter function private.customer_agreement_pix_target(text, uuid, integer) rename to customer_agreement_pix_target_before_manual_boleto;
revoke all on function private.customer_agreement_pix_target_before_manual_boleto(text, uuid, integer)
  from public, anon, authenticated, service_role;
create function public.customer_agreement_pix_target(p_token text, p_sale_id uuid, p_number integer)
returns table (agreement_installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text,
  charge_id text, pix_copy_paste text, pix_expires_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  return query
  select resolved.agreement_installment_id, resolved.amount_cents, resolved.protocol, resolved.payer_name,
    resolved.payer_cpf, resolved.payer_email, resolved.charge_id, resolved.pix_copy_paste, resolved.pix_expires_at
  from private.customer_agreement_pix_target_before_manual_boleto(p_token, p_sale_id, p_number) resolved
  join public.agreement_installments ai on ai.id = resolved.agreement_installment_id
  where ai.status = 'open' and ai.boleto_url is null and ai.digitable_line is null;
end;
$$;
revoke all on function public.customer_agreement_pix_target(text, uuid, integer) from public;
grant execute on function public.customer_agreement_pix_target(text, uuid, integer) to anon, authenticated;

alter function public.portal_agreement_pix_target(text, integer) set schema private;
alter function private.portal_agreement_pix_target(text, integer) rename to portal_agreement_pix_target_before_manual_boleto;
revoke all on function private.portal_agreement_pix_target_before_manual_boleto(text, integer)
  from public, anon, authenticated, service_role;
create function public.portal_agreement_pix_target(p_token text, p_number integer)
returns table (agreement_installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text,
  charge_id text, pix_copy_paste text, pix_expires_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  return query
  select resolved.agreement_installment_id, resolved.amount_cents, resolved.protocol, resolved.payer_name,
    resolved.payer_cpf, resolved.payer_email, resolved.charge_id, resolved.pix_copy_paste, resolved.pix_expires_at
  from private.portal_agreement_pix_target_before_manual_boleto(p_token, p_number) resolved
  join public.agreement_installments ai on ai.id = resolved.agreement_installment_id
  where ai.status = 'open' and ai.boleto_url is null and ai.digitable_line is null;
end;
$$;
revoke all on function public.portal_agreement_pix_target(text, integer) from public;
grant execute on function public.portal_agreement_pix_target(text, integer) to anon, authenticated;

alter function public.pay_link_agreement_pix_target(text, integer) set schema private;
alter function private.pay_link_agreement_pix_target(text, integer) rename to pay_link_agreement_pix_target_before_manual_boleto;
revoke all on function private.pay_link_agreement_pix_target_before_manual_boleto(text, integer)
  from public, anon, authenticated, service_role;
create function public.pay_link_agreement_pix_target(p_token text, p_number integer)
returns table (agreement_installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text,
  charge_id text, pix_copy_paste text, pix_expires_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  return query
  select resolved.agreement_installment_id, resolved.amount_cents, resolved.protocol, resolved.payer_name,
    resolved.payer_cpf, resolved.payer_email, resolved.charge_id, resolved.pix_copy_paste, resolved.pix_expires_at
  from private.pay_link_agreement_pix_target_before_manual_boleto(p_token, p_number) resolved
  join public.agreement_installments ai on ai.id = resolved.agreement_installment_id
  where ai.status = 'open' and ai.boleto_url is null and ai.digitable_line is null;
end;
$$;
revoke all on function public.pay_link_agreement_pix_target(text, integer) from public;
grant execute on function public.pay_link_agreement_pix_target(text, integer) to anon, authenticated;
