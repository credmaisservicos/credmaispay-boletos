-- Entry payment methods (docs/superpowers/plans/2026-11-10-antecipacao.md, lot 3). The entry always goes to
-- CredMaisPay: the customer pays by Pix or credit card (Asaas payment link), or pays cash at the store and the
-- store pays the entry by Pix (payer: the store). The advance is released only after the entry is paid.

alter table public.asaas_operations drop constraint asaas_operations_billing_type_check;
alter table public.asaas_operations add constraint asaas_operations_billing_type_check check (billing_type in ('PIX', 'BOLETO', 'CREDIT_CARD'));
alter table public.sales add column entry_charge_method text check (entry_charge_method in ('customer_pix', 'card', 'store_pix'));

-- Same rules as attach_entry_charge, recording the method. For a card charge the stored text is the Asaas
-- payment link (https), shown to the customer instead of a Pix code.
create function public.attach_entry_charge(p_sale_id uuid, p_charge_id text, p_copy_paste text, p_expires_at timestamptz, p_method text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_method not in ('customer_pix', 'card', 'store_pix') or (p_method = 'card' and p_copy_paste !~ '^https://') then
    raise exception 'invalid charge details' using errcode = '22023';
  end if;
  perform public.attach_entry_charge(p_sale_id, p_charge_id, p_copy_paste, p_expires_at);
  update public.sales set entry_charge_method = p_method where id = p_sale_id;
end; $$;

-- Changing the method: the server cancels the open charge at Asaas first, then releases it here so a new one
-- can be attached. Only the charge currently attached, and only while the entry is still unpaid.
create function public.release_entry_charge(p_sale_id uuid, p_charge_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_sale public.sales;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or v_sale.entry_status <> 'pending' or v_sale.entry_charge_id is distinct from p_charge_id then
    raise exception 'entry charge not releasable' using errcode = '22023';
  end if;
  update public.sales set entry_charge_expires_at = now() - interval '1 second', entry_pix_copy_paste = null where id = p_sale_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, null, 'entry.charge_replaced', jsonb_build_object('sale_id', v_sale.id, 'previous_method', v_sale.entry_charge_method));
end; $$;

revoke all on function public.attach_entry_charge(uuid, text, text, timestamptz, text), public.release_entry_charge(uuid, text) from public, anon, authenticated;
grant execute on function public.attach_entry_charge(uuid, text, text, timestamptz, text), public.release_entry_charge(uuid, text) to service_role;
