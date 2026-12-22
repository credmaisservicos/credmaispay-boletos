-- A credit sale is only delivered after the customer accepts the contract. Block marking the delivery date
-- while the sale's contract is not accepted. Scheduling, notes and deliveries recorded before this rule stay.
create or replace function private.guard_sale_delivery_contract()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.delivered_on is not null
    and (tg_op = 'INSERT' or old.delivered_on is null)
    and exists (select 1 from public.sale_contracts c where c.sale_id = new.sale_id and c.status <> 'accepted') then
    raise exception 'contract not accepted' using errcode = 'P0D01', hint = 'delivery requires the accepted contract';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_sale_delivery_contract() from public;

drop trigger if exists sale_deliveries_contract_accepted on public.sale_deliveries;
create trigger sale_deliveries_contract_accepted
  before insert or update on public.sale_deliveries
  for each row execute function private.guard_sale_delivery_contract();
