-- Enforce cancellation permission in the database as well as the server action.
create or replace function public.cancel_sale(p_sale_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_cancelled integer;
begin
  if not (select private.operator_can('finance')) then
    raise exception 'operator finance access required' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then
    raise exception 'reason required' using errcode = '22023';
  end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
  if v_sale.status <> 'active' then raise exception 'sale is not active' using errcode = '22023'; end if;

  update public.notification_jobs set status = 'cancelled', updated_at = now()
  where status = 'scheduled' and installment_id in (
    select id from public.installments where sale_id = v_sale.id and status not in ('paid', 'cancelled')
  );
  update public.installments set status = 'cancelled' where sale_id = v_sale.id and status not in ('paid', 'cancelled');
  get diagnostics v_cancelled = row_count;
  update public.sales
  set status = 'cancelled', entry_status = case when entry_status = 'pending' then 'cancelled' else entry_status end
  where id = v_sale.id;
  update public.applications set status = 'cancelled', updated_at = now() where id = v_sale.application_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'sale.cancelled',
    jsonb_build_object('reason', trim(p_reason), 'sale_id', v_sale.id, 'cancelled_installments', v_cancelled));
end;
$$;
