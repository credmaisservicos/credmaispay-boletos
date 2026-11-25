-- A sale cannot be cancelled while any tracked Asaas charge can still be paid.
-- Charge claims and cancellation both lock the parent sale, closing the race in either order.
alter table public.sales add column if not exists cancellation_pending_at timestamptz;

create function public.reserve_sale_cancellation(p_sale_id uuid, p_request_id uuid default null)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_request public.sale_cancellation_requests;
  v_now timestamptz := now();
begin
  if (coalesce((select auth.role()), '') <> 'service_role' and not private.operator_can('finance')) then
    raise exception 'operator finance access required' using errcode = '42501';
  end if;
  if p_request_id is not null then
    select * into v_request from public.sale_cancellation_requests where id = p_request_id for update;
    if not found or v_request.sale_id <> p_sale_id or v_request.status <> 'pending' then
      raise exception 'cancellation request is not pending' using errcode = '22023';
    end if;
  end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or v_sale.status <> 'active' then raise exception 'sale is not active' using errcode = '22023'; end if;
  if private.sale_cancel_blocker(p_sale_id) is not null then
    raise exception 'sale_not_cancellable:%', private.sale_cancel_blocker(p_sale_id) using errcode = '22023';
  end if;
  if exists (select 1 from public.sale_payment_creations c where c.sale_id = p_sale_id and c.expires_at > v_now) then
    raise exception 'sale_payment_creation_in_progress' using errcode = '55P03';
  end if;
  if v_sale.cancellation_pending_at is not null and v_sale.cancellation_pending_at > v_now - interval '10 minutes' then
    raise exception 'sale cancellation already in progress' using errcode = '55P03';
  end if;
  update public.sales set cancellation_pending_at = v_now where id = p_sale_id;
  return v_now;
end;
$$;
revoke all on function public.reserve_sale_cancellation(uuid, uuid) from public, anon;
grant execute on function public.reserve_sale_cancellation(uuid, uuid) to authenticated, service_role;

create function public.release_sale_cancellation(p_sale_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (coalesce((select auth.role()), '') <> 'service_role' and not private.operator_can('finance')) then
    raise exception 'operator finance access required' using errcode = '42501';
  end if;
  update public.sales set cancellation_pending_at = null
  where id = p_sale_id and status = 'active';
end;
$$;
revoke all on function public.release_sale_cancellation(uuid) from public, anon, authenticated;
grant execute on function public.release_sale_cancellation(uuid) to service_role;

create function private.guard_active_sale_asaas_operation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
  v_target uuid;
  v_sale_id uuid;
  v_status text;
  v_cancellation_pending_at timestamptz;
begin
  if new.kind <> 'charge' or new.state not in ('creating', 'created', 'uncertain') then return new; end if;
  if new.target_reference !~* '^(installment|agreement_installment|entry|payoff|bundle):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return new; end if;

  v_kind := split_part(new.target_reference, ':', 1);
  v_target := split_part(new.target_reference, ':', 2)::uuid;
  if v_kind = 'installment' then
    select s.id into v_sale_id from public.installments i join public.sales s on s.id = i.sale_id
      where i.id = v_target for update of s;
  elsif v_kind = 'agreement_installment' then
    select s.id into v_sale_id from public.agreement_installments ai
      join public.agreements a on a.id = ai.agreement_id join public.sales s on s.id = a.sale_id
      where ai.id = v_target for update of s;
  else
    v_sale_id := v_target;
    perform 1 from public.sales where id = v_sale_id for update;
  end if;

  if v_sale_id is null then raise exception 'asaas charge sale target not found' using errcode = '22023'; end if;
  select status, cancellation_pending_at into v_status, v_cancellation_pending_at from public.sales where id = v_sale_id;
  if v_status is distinct from 'active' or v_cancellation_pending_at > now() - interval '10 minutes' then
    raise exception 'sale is not accepting new charges' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_active_sale_asaas_operation() from public, anon, authenticated;
drop trigger if exists guard_active_sale_asaas_operation on public.asaas_operations;
create trigger guard_active_sale_asaas_operation
before insert or update of kind, state, target_reference on public.asaas_operations
for each row execute function private.guard_active_sale_asaas_operation();

-- Pix Automatic does not use asaas_operations for its authorization request. Serialize its
-- local authorization claim with sale cancellation using the same parent-sale lock.
create function private.guard_active_sale_pix_automatic_authorization()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_cancellation_pending_at timestamptz;
begin
  if new.status not in ('created', 'active') then return new; end if;
  select status, cancellation_pending_at into v_status, v_cancellation_pending_at
  from public.sales where id = new.sale_id for update;
  if not found or v_status is distinct from 'active'
     or v_cancellation_pending_at > now() - interval '10 minutes' then
    raise exception 'sale is not accepting Pix Automatic authorizations' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_active_sale_pix_automatic_authorization() from public, anon, authenticated;
drop trigger if exists guard_active_sale_pix_automatic_authorization on public.pix_automatic_authorizations;
create trigger guard_active_sale_pix_automatic_authorization
before insert or update of sale_id, status on public.pix_automatic_authorizations
for each row execute function private.guard_active_sale_pix_automatic_authorization();

create function private.block_sale_cancellation_with_active_asaas_charges()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status <> 'cancelled' or old.status is not distinct from 'cancelled' then return new; end if;
  if new.cancellation_pending_at is null or new.cancellation_pending_at <= now() - interval '10 minutes' then
    raise exception 'sale_cancellation_reservation_required' using errcode = '22023';
  end if;
  if private.sale_cancel_blocker(new.id) is not null then
    raise exception 'sale_not_cancellable:%', private.sale_cancel_blocker(new.id) using errcode = '22023';
  end if;
  if exists (
    select 1 from public.asaas_operations o
    where o.kind = 'charge' and o.state in ('creating', 'created', 'uncertain')
      and (
        o.target_reference in ('entry:' || new.id::text, 'payoff:' || new.id::text, 'bundle:' || new.id::text)
        or exists (
          select 1 from public.installments i
          where i.sale_id = new.id and o.target_reference = 'installment:' || i.id::text
        )
        or exists (
          select 1 from public.agreement_installments ai join public.agreements a on a.id = ai.agreement_id
          where a.sale_id = new.id and o.target_reference = 'agreement_installment:' || ai.id::text
        )
      )
  ) then
    raise exception 'sale_has_active_asaas_charge' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.pix_automatic_authorizations a
    where a.sale_id = new.id and a.status in ('created', 'active')
  ) then
    raise exception 'sale_has_active_pix_automatic_authorization' using errcode = '22023';
  end if;
  new.cancellation_pending_at := null;
  return new;
end;
$$;
revoke all on function private.block_sale_cancellation_with_active_asaas_charges() from public, anon, authenticated;
drop trigger if exists block_sale_cancellation_with_active_asaas_charges on public.sales;
create trigger block_sale_cancellation_with_active_asaas_charges
before update of status on public.sales
for each row execute function private.block_sale_cancellation_with_active_asaas_charges();

create function private.block_payout_during_sale_cancellation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_pending timestamptz;
begin
  if new.status <> 'processing' or old.status = 'processing' then return new; end if;
  select cancellation_pending_at into v_pending from public.sales where id = new.sale_id for update;
  if v_pending > now() - interval '10 minutes' then raise exception 'sale cancellation in progress' using errcode = '55P03'; end if;
  return new;
end;
$$;
revoke all on function private.block_payout_during_sale_cancellation() from public, anon, authenticated;
drop trigger if exists block_payout_during_sale_cancellation on public.store_payouts;
create trigger block_payout_during_sale_cancellation
before update of status on public.store_payouts
for each row execute function private.block_payout_during_sale_cancellation();

create function private.block_reject_during_sale_cancellation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'pending' and new.status = 'rejected'
     and exists (select 1 from public.sales s where s.id = old.sale_id and s.cancellation_pending_at > now() - interval '10 minutes') then
    raise exception 'sale cancellation in progress' using errcode = '55P03';
  end if;
  return new;
end;
$$;
revoke all on function private.block_reject_during_sale_cancellation() from public, anon, authenticated;
drop trigger if exists block_reject_during_sale_cancellation on public.sale_cancellation_requests;
create trigger block_reject_during_sale_cancellation
before update of status on public.sale_cancellation_requests
for each row execute function private.block_reject_during_sale_cancellation();

notify pgrst, 'reload schema';
