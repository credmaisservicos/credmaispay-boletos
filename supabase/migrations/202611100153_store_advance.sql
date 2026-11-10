-- Store advance model (docs/superpowers/plans/2026-11-10-antecipacao.md, lot 2).
-- The store no longer receives a payout per paid installment. CredMaisPay advances the full sale amount minus the
-- commission already computed on the sale (5% by default): R$ 1.000 -> R$ 950. The advance is created when the
-- contract is accepted and, if the sale has an entry, the entry is paid; finance approves it and the existing
-- payout worker transfers it through Asaas. Default risk stays with CredMaisPay: nothing is charged back.

-- Sales created before this migration keep their per-installment payouts (there are none in production today).
alter table public.sales add column payout_model text not null default 'advance' check (payout_model in ('installments', 'advance'));
update public.sales set payout_model = 'installments';

alter table public.store_payouts drop constraint store_payouts_source_check;
alter table public.store_payouts add constraint store_payouts_source_check check (source in ('installment', 'entry', 'agreement', 'advance'));
alter table public.store_payouts drop constraint store_payouts_status_check;
alter table public.store_payouts add constraint store_payouts_status_check
  check (status in ('awaiting_approval', 'pending', 'processing', 'completed', 'failed', 'cancelled'));
alter table public.store_payouts add column approved_at timestamptz, add column approved_by uuid references auth.users(id);
create unique index store_payouts_one_advance_idx on public.store_payouts(sale_id) where source = 'advance' and status <> 'cancelled';

-- Single gate for every existing payout path (installment, entry, agreement, manual payments): an advance-model
-- sale never gets those payouts. The inserts use "on conflict do nothing" without RETURNING, so skipping is safe.
create function private.skip_payouts_of_advance_sales() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.source <> 'advance' and exists (select 1 from public.sales s where s.id = new.sale_id and s.payout_model = 'advance') then
    return null;
  end if;
  return new;
end $$;
create trigger store_payouts_advance_model before insert on public.store_payouts
  for each row execute function private.skip_payouts_of_advance_sales();

-- Creates the advance once the sale is ready; idempotent (one live advance per sale).
create function private.create_sale_advance(p_sale_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v public.sales;
begin
  select * into v from public.sales where id = p_sale_id for update;
  if not found or v.payout_model <> 'advance' or v.status not in ('active', 'paid') then return; end if;
  if coalesce(v.entry_cents, 0) > 0 and v.entry_status is distinct from 'paid' then return; end if;
  if not exists (select 1 from public.sale_contracts c where c.sale_id = v.id and c.status = 'accepted') then return; end if;
  if v.sale_amount_cents - v.commission_cents <= 0 then return; end if;
  insert into public.store_payouts (store_id, sale_id, source, amount_cents, gross_cents, commission_cents, status)
  values (v.store_id, v.id, 'advance', v.sale_amount_cents - v.commission_cents, v.sale_amount_cents, v.commission_cents, 'awaiting_approval')
  on conflict do nothing;
  if found then
    insert into public.audit_events (store_id, application_id, event_type, details)
    values (v.store_id, v.application_id, 'payout.advance_created',
      jsonb_build_object('sale_id', v.id, 'amount_cents', v.sale_amount_cents - v.commission_cents, 'commission_cents', v.commission_cents));
  end if;
end $$;

create function private.advance_after_contract() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted' then perform private.create_sale_advance(new.sale_id); end if;
  return null;
end $$;
create trigger sale_contracts_create_advance after update of status on public.sale_contracts
  for each row execute function private.advance_after_contract();

create function private.advance_after_entry() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.entry_status = 'paid' and old.entry_status is distinct from 'paid' then perform private.create_sale_advance(new.id); end if;
  return null;
end $$;
create trigger sales_create_advance after update of entry_status on public.sales
  for each row execute function private.advance_after_entry();

-- A cancelled sale drops an advance that was never sent to the bank. One already sent stays as it is
-- (recovering it from the store is a business decision, not automatic).
create function private.cancel_advance_with_sale() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    update public.store_payouts set status = 'cancelled', cancelled_at = now(), cancelled_by = (select auth.uid()), cancel_reason = 'Venda cancelada'
    where sale_id = new.id and source = 'advance' and status in ('awaiting_approval', 'pending', 'failed')
      and attempts = 0 and provider_transfer_id is null;
  end if;
  return null;
end $$;
create trigger sales_cancel_advance after update of status on public.sales
  for each row execute function private.cancel_advance_with_sale();

-- Finance releases an advance to the payout worker.
create function public.approve_store_advance(p_payout_id uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
declare v public.store_payouts;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance access required' using errcode = '42501'; end if;
  update public.store_payouts set status = 'pending', approved_at = now(), approved_by = (select auth.uid())
  where id = p_payout_id and source = 'advance' and status = 'awaiting_approval'
  returning * into v;
  if not found then raise exception 'advance not awaiting approval' using errcode = '22023'; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v.store_id, (select auth.uid()), 'payout.advance_approved', jsonb_build_object('payout_id', v.id, 'sale_id', v.sale_id, 'amount_cents', v.amount_cents));
end $$;

revoke all on function private.skip_payouts_of_advance_sales(), private.create_sale_advance(uuid), private.advance_after_contract(),
  private.advance_after_entry(), private.cancel_advance_with_sale() from public, anon, authenticated;
revoke all on function public.approve_store_advance(uuid) from public, anon;
grant execute on function public.approve_store_advance(uuid) to authenticated;
