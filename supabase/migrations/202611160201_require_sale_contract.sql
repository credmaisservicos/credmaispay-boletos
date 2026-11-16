-- A sale and its customer signature link must never commit without an immutable contract snapshot.
create function private.require_sale_contract()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.sale_contracts
    where sale_id = new.id and status <> 'cancelled'
  ) then
    raise exception 'sale contract required' using errcode = 'P0001';
  end if;
  return null;
end;
$$;
revoke all on function private.require_sale_contract() from public;

-- Alphabetical trigger order places this after the existing deferred contract creator.
create constraint trigger sales_zz_require_contract
after insert on public.sales
deferrable initially deferred
for each row execute function private.require_sale_contract();
