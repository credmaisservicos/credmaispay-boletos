create or replace function public.attach_customer_app_sale_payoff_charge(p_session_hash text,p_sale_id uuid,p_reservation_id uuid,
  p_charge_id text,p_copy_paste text,p_expires_at timestamptz,p_amount_cents bigint)
returns void language plpgsql security definer set search_path='' as $$
declare v_store uuid; v_new_charge boolean:=false;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode='42501';
  end if;

  -- Keep the original attachment's sale lock and its cancellation outside telemetry handling.
  select s.store_id into v_store from public.sales s where s.id=p_sale_id for update;
  begin
    if private.credit_product_metrics_enabled(v_store) then
      v_new_charge:=not exists(select 1 from public.sale_payoffs where charge_id=p_charge_id);
    end if;
  exception when query_canceled or others then
    v_new_charge:=false;
  end;

  perform public.attach_reserved_sale_payoff_charge(p_sale_id,p_reservation_id,p_charge_id,p_copy_paste,p_expires_at,p_amount_cents);

  if not v_new_charge then return; end if;
  begin
    if not private.credit_product_metrics_enabled(v_store) then return; end if;
    insert into private.product_customer_app_pix_payoffs(payoff_id,sale_id,charge_id)
    select p.id,p.sale_id,p.charge_id
    from public.sale_payoffs p
    join public.bank_charge_history h on h.charge_id=p.charge_id and h.target_kind='payoff'
      and h.target_id=p.id and h.store_id=p.store_id and h.amount_cents=p.amount_cents
    join public.asaas_operations o on o.store_id=p.store_id and o.target_reference='payoff:'||p.sale_id
      and o.kind='charge' and o.billing_type='PIX' and o.state='created' and o.customer_id is not null and o.amount_cents=p.amount_cents
      and o.environment=split_part(p.charge_id,':',2) and o.remote_id=split_part(p.charge_id,':',3)
      and p.charge_id='asaas:'||o.environment||':'||o.remote_id
    where p.sale_id=p_sale_id and p.store_id=v_store and p.charge_id=p_charge_id
      and exists (
        select 1 from public.sales s
        join public.applications a on a.id=s.application_id and a.store_id=s.store_id
        join public.customers c on c.id=a.customer_id and c.store_id=s.store_id
        join public.customer_sessions cs on cs.cpf=c.cpf
        where s.id=p.sale_id and s.store_id=p.store_id and cs.token_hash=p_session_hash
          and cs.revoked_at is null and cs.expires_at>clock_timestamp()
      )
    on conflict do nothing;
    if found then
      perform private.insert_credit_product_event('customer.pix_generated','cliente',v_store,'customer');
    end if;
  exception when query_canceled or others then
    -- Only provenance and telemetry are in this subtransaction.
    return;
  end;
end;
$$;

create or replace function private.record_customer_payoff_paid_product_event()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_store uuid;
begin
  select h.store_id into v_store
  from private.product_customer_app_pix_payoffs m
  join public.bank_charge_history h on h.charge_id=m.charge_id and h.target_kind='payoff' and h.target_id=m.payoff_id
  join public.sale_payoffs p on p.id=m.payoff_id and p.sale_id=m.sale_id and p.store_id=h.store_id
    and p.charge_id=m.charge_id and p.status='paid'
  where m.charge_id=new.charge_id;
  if found and private.credit_product_metrics_enabled(v_store) then
    perform private.insert_credit_product_event('customer.pix_paid','cliente',v_store,'system');
  end if;
  return null;
exception when query_canceled or others then
  -- This AFTER trigger leaves the settlement and webhook outcome outside the handler.
  return null;
end;
$$;
