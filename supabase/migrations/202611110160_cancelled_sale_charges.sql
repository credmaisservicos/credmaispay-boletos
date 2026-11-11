-- A cancelled sale left charges open at Asaas: the entry Pix or card link, and the Pix Automático instructions
-- already created for its installments. The stale charge sweep (migration 158) now covers every billing type of
-- an installment (boleto and Pix Automático instruction) and the entry of a cancelled sale.
create or replace function public.stale_installment_boletos(p_environment text, p_limit integer default 20)
returns table (operation_id uuid, remote_id text, result jsonb) language sql stable security definer set search_path = '' as $$
  select o.id, o.remote_id, o.result from public.asaas_operations o
  where o.environment = p_environment and o.kind = 'charge' and o.state = 'created' and o.remote_id is not null
    and coalesce(o.result ->> 'carnet_check', '') = ''
    and (
      exists (select 1 from public.installments i where o.target_reference = 'installment:' || i.id::text and i.status in ('paid', 'cancelled'))
      or exists (select 1 from public.sales s where o.target_reference = 'entry:' || s.id::text and s.status = 'cancelled')
    )
  order by o.updated_at
  limit least(greatest(coalesce(p_limit, 20), 1), 100);
$$;

-- No cancellation after the product is delivered (business rule), nor after the advance went to the store: the
-- store already received the sale value and there is nothing to recover it from. Returns why, or null.
create function private.sale_cancel_blocker(p_sale_id uuid) returns text language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.sale_deliveries d where d.sale_id = p_sale_id and d.delivered_on is not null) then 'delivered'
    when exists (select 1 from public.store_payouts p where p.sale_id = p_sale_id and p.source = 'advance'
      and (p.status in ('processing', 'completed') or p.provider_transfer_id is not null or p.attempts > 0)) then 'advance_sent'
  end;
$$;

-- For the screens: same rule, read with the caller's RLS (a sale the caller cannot see gives null).
create function public.sale_cancel_blocker(p_sale_id uuid) returns text language sql stable security invoker set search_path = '' as $$
  select case
    when exists (select 1 from public.sale_deliveries d where d.sale_id = p_sale_id and d.delivered_on is not null) then 'delivered'
    when exists (select 1 from public.store_payouts p where p.sale_id = p_sale_id and p.source = 'advance'
      and (p.status in ('processing', 'completed') or p.provider_transfer_id is not null or p.attempts > 0)) then 'advance_sent'
  end;
$$;
grant execute on function public.sale_cancel_blocker(uuid) to authenticated;

create function private.guard_sale_cancellation() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_reason text;
begin
  if tg_table_name = 'sales' and not (new.status = 'cancelled' and old.status is distinct from 'cancelled') then return new; end if;
  v_reason := private.sale_cancel_blocker(case when tg_table_name = 'sales' then new.id else new.sale_id end);
  if v_reason is not null then
    raise exception 'sale_not_cancellable:%', v_reason using errcode = '22023';
  end if;
  return new;
end; $$;
create trigger guard_sale_cancellation before update of status on public.sales for each row execute function private.guard_sale_cancellation();
create trigger guard_sale_cancellation before insert on public.sale_cancellation_requests for each row execute function private.guard_sale_cancellation();
