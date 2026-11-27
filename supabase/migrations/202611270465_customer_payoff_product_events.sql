alter table private.product_events
  drop constraint product_events_shape_check,
  add constraint product_events_shape_check check (coalesce(case
    when event in ('import.started','import.completed','import.with_errors') then
      panel='loja' and actor_role in ('store_admin','store_staff')
      and properties->>'kind' in ('customers','products') and properties->>'origin' in ('spreadsheet','json','api','nfe','connector')
      and properties=jsonb_build_object('kind',properties->>'kind','origin',properties->>'origin')
    when event in ('application.started','application.submitted','sale.completed') then
      panel='loja' and actor_role in ('store_admin','store_staff') and properties='{}'::jsonb
    when event='application.abandoned' then
      panel='loja' and actor_role='system' and properties='{}'::jsonb
    when event='analysis.queued' then
      panel='operador' and actor_role in ('store_admin','store_staff') and properties='{}'::jsonb
    when event='analysis.opened' then
      panel='operador' and actor_role='operator' and properties='{}'::jsonb
    when event='analysis.decided' then
      panel='operador' and actor_role in ('operator','system')
      and properties->>'outcome' in ('approved','rejected','needs_information')
      and properties-array['outcome','duration_minutes']='{}'::jsonb
    when event='contract.link_sent' then
      panel='loja' and actor_role='system' and properties='{}'::jsonb
    when event='contract.accepted' then
      ((panel='cliente' and actor_role in ('customer','system')) or (panel='loja' and actor_role in ('store_admin','store_staff')))
      and (not (properties ? 'channel') or properties->>'channel' in ('portal_link','customer_session','counter_verified'))
      and properties-array['channel','duration_minutes']='{}'::jsonb
    when event='customer.pix_generated' then
      panel='cliente' and actor_role='customer' and properties='{}'::jsonb
    when event='customer.pix_paid' then
      panel='cliente' and actor_role='system' and properties='{}'::jsonb
    else false end, false) and (not (properties ? 'duration_minutes') or
      (jsonb_typeof(properties->'duration_minutes')='number' and properties->>'duration_minutes' ~ '^(0|[1-9][0-9]*)$'
        and properties->'duration_minutes' between '0'::jsonb and '43200'::jsonb)));

-- Origin belongs to the operational payoff. Event rows never carry these identifiers.
create table private.product_customer_app_pix_payoffs (
  payoff_id uuid primary key references public.sale_payoffs(id) on delete cascade,
  sale_id uuid not null references public.sales(id),
  charge_id text not null unique references public.bank_charge_history(charge_id)
);
alter table private.product_customer_app_pix_payoffs enable row level security;
revoke all on private.product_customer_app_pix_payoffs from public,anon,authenticated,service_role;

create function public.attach_customer_app_sale_payoff_charge(p_session_hash text,p_sale_id uuid,p_reservation_id uuid,
  p_charge_id text,p_copy_paste text,p_expires_at timestamptz,p_amount_cents bigint)
returns void language plpgsql security definer set search_path='' as $$
declare v_store uuid; v_new_charge boolean:=false;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode='42501';
  end if;

  begin
    select s.store_id into v_store
    from public.sales s
    join public.applications a on a.id=s.application_id and a.store_id=s.store_id
    join public.customers c on c.id=a.customer_id and c.store_id=s.store_id
    join public.customer_sessions cs on cs.cpf=c.cpf
    where s.id=p_sale_id and cs.token_hash=p_session_hash and cs.revoked_at is null and cs.expires_at>now()
      and private.credit_product_metrics_enabled(s.store_id);
    if found then
      perform 1 from public.sales where id=p_sale_id for update;
      v_new_charge:=not exists(select 1 from public.sale_payoffs where charge_id=p_charge_id);
    end if;
  exception when others then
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
    on conflict do nothing;
    if found then
      perform private.insert_credit_product_event('customer.pix_generated','cliente',v_store,'customer');
    end if;
  exception when others then
    -- Roll back only telemetry. The existing charge attachment has already succeeded.
    return;
  end;
end;
$$;
revoke all on function public.attach_customer_app_sale_payoff_charge(text,uuid,uuid,text,text,timestamptz,bigint)
  from public,anon,authenticated,service_role;
grant execute on function public.attach_customer_app_sale_payoff_charge(text,uuid,uuid,text,text,timestamptz,bigint) to service_role;

create function private.record_customer_payoff_paid_product_event()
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
exception when others then
  -- Preserve the confirmed settlement and the original webhook outcome.
  return null;
end;
$$;
revoke all on function private.record_customer_payoff_paid_product_event() from public,anon,authenticated,service_role;

create trigger customer_payoff_paid_product_event after update of outcome on public.provider_webhook_events
  for each row when (new.provider='asaas' and new.outcome='payoff_paid' and old.outcome is distinct from new.outcome)
  execute function private.record_customer_payoff_paid_product_event();

notify pgrst,'reload schema';
