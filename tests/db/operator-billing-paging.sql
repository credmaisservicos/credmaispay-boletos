-- requires: operator-billing-agenda-and-reminders.sql
with agreement as (
  insert into public.agreements (store_id, sale_id, original_cents, late_charges_cents, discount_cents,
    total_cents, installment_count, store_share_cents, created_by)
  values (current_setting('qa.delivery.store_b')::uuid, current_setting('qa.delivery.sale_b')::uuid,
    10000, 0, 0, 10000, 1, 0, current_setting('qa.delivery.user_b')::uuid)
  returning id, store_id
)
insert into public.agreement_installments (agreement_id, store_id, number, due_on, amount_cents)
select id, store_id, 1, current_date + 230, 10000 from agreement;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"99000000-0000-4000-8000-000000000082","role":"authenticated","aal":"aal2"}', true);
do $$
declare
  v_from date := current_date + 200;
  v_a uuid := current_setting('qa.delivery.store_a')::uuid;
  v_b uuid := current_setting('qa.delivery.store_b')::uuid;
  v_rows jsonb;
  v_previous jsonb;
begin
  v_rows := public.operator_billing_installment_page(v_from, v_a, v_from, 'semana', null, 30);
  if v_rows->>'page' <> '21' or v_rows->>'total' <> '1050' or jsonb_array_length(v_rows->'rows') <> 50 then
    raise exception 'installment paging lost installments beyond the first 500 or did not clamp the page';
  end if;
  v_previous := public.operator_billing_installment_page(v_from, v_a, v_from, 'semana', null, 20);
  if exists (
    select 1
    from jsonb_array_elements(v_previous->'rows') a
    join jsonb_array_elements(v_rows->'rows') b on a->>'id' = b->>'id'
  ) then
    raise exception 'adjacent pages reused installments with the same due date';
  end if;

  v_rows := public.operator_billing_installment_page(v_from, null, null, 'abertas', 'DELIVERY B', 1);
  if v_rows->>'total' <> '4' or v_rows->'rows'->0->>'store_id' <> v_b::text
    or v_rows->'rows'->0->>'due_on' <> (v_from - 1)::text
    or v_rows->'rows'->3->>'due_on' <> (v_from + 35)::text then
    raise exception 'query, status or due-date order did not apply across all installments';
  end if;
  -- "A cobrar" keeps overdue and the next 30 days; "Futuras" holds the rest of the open installments.
  if (public.operator_billing_installment_page(v_from, null, null, 'cobrar', 'DELIVERY B', 1)->>'total')::int
      + (public.operator_billing_installment_page(v_from, null, null, 'futuras', 'DELIVERY B', 1)->>'total')::int <> 4
    or (public.operator_billing_installment_page(v_from, null, null, 'futuras', 'DELIVERY B', 1)->>'total')::int < 1
    or exists (select 1 from jsonb_array_elements(public.operator_billing_installment_page(v_from, null, null, 'cobrar', 'DELIVERY B', 1)->'rows') r
      where (r->>'due_on')::date > v_from + 30)
    or exists (select 1 from jsonb_array_elements(public.operator_billing_installment_page(v_from, null, null, 'futuras', 'DELIVERY B', 1)->'rows') r
      where (r->>'due_on')::date <= v_from + 30) then
    raise exception 'collect and future filters split the open installments incorrectly';
  end if;
  v_rows := public.operator_billing_installment_page(v_from, v_b, null, 'pagas', null, 1);
  if v_rows->>'total' <> '1' or v_rows->'rows'->0->>'status' <> 'paid' then
    raise exception 'paid filter ignored';
  end if;
  if (public.operator_billing_installment_page(v_from, null, null, 'todas', '%', 1)->>'total') <> '0' then
    raise exception 'literal search became a wildcard';
  end if;

  v_rows := public.operator_billing_reminder_page('scheduled', 'email', null, 21);
  if v_rows->>'page' <> '21' or v_rows->>'total' <> '1051' or jsonb_array_length(v_rows->'rows') <> 50 then
    raise exception 'reminder paging lost reminders beyond 500';
  end if;
  v_rows := public.operator_billing_reminder_page('scheduled', 'email', null, 22);
  if v_rows->>'page' <> '22' or jsonb_array_length(v_rows->'rows') <> 1
    or v_rows->'rows'->0->>'agreement_installment_id' is null then
    raise exception 'last reminder page omitted the agreement';
  end if;
  v_rows := public.operator_billing_reminder_page('failed', 'email', 'Delivery B', 1);
  if v_rows->>'total' <> '2' or v_rows->'rows'->0->>'store_id' <> v_b::text
    or v_rows->'rows'->0->>'scheduled_on' <> (v_from + 34)::text then
    raise exception 'reminder filters or date order changed';
  end if;
  if (public.operator_billing_reminder_page('failed', 'whatsapp', null, 1)->>'total') <> '0' then
    raise exception 'reminder channel filter failed';
  end if;
  v_rows := public.operator_billing_reminder_page('scheduled', 'email', (
    select protocol from public.applications where id = current_setting('qa.delivery.app_b')::uuid
  ), 1);
  if v_rows->>'total' <> '1' or v_rows->'rows'->0->>'agreement_installment_id' is null
    or v_rows->'rows'->0->>'installment_id' is not null then
    raise exception 'protocol search omitted a reminder for an agreement';
  end if;
end;
$$;

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.delivery.user_a'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
do $$
begin
  begin
    perform public.operator_billing_installment_page(current_date, current_setting('qa.delivery.store_b')::uuid, null, 'todas', null, 1);
    raise exception 'store obtained operator installment page access';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.operator_billing_reminder_page(null, null, null, 1);
    raise exception 'store obtained operator reminder page access';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
