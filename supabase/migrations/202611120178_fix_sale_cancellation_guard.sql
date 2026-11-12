-- Cancelling a sale failed with 'record "new" has no field "sale_id"': PL/pgSQL evaluates the whole
-- CASE against the trigger row, so new.sale_id breaks on public.sales. Read each table's key in its own branch.
create or replace function private.guard_sale_cancellation()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_reason text;
  v_sale uuid;
begin
  if tg_table_name = 'sales' then
    if not (new.status = 'cancelled' and old.status is distinct from 'cancelled') then return new; end if;
    v_sale := new.id;
  else
    v_sale := new.sale_id;
  end if;
  v_reason := private.sale_cancel_blocker(v_sale);
  if v_reason is not null then
    raise exception 'sale_not_cancellable:%', v_reason using errcode = '22023';
  end if;
  return new;
end; $function$;
