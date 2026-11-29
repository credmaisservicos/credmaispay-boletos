-- requires: store-delivery-isolation.sql
-- A paid installment queues the receipt; the claim returns a private link and the balance; the link opens the receipt.
do $$
declare
  v_app uuid; v_sale uuid; v_first uuid; v_token text; v_row record; v_view jsonb;
begin
  insert into public.applications (request_key, store_id, customer_id, proposed_sale_amount_cents, proposed_entry_cents,
    proposed_installment_count, proposed_installment_cents, proposed_first_due_on, created_by, consent_at)
  values (gen_random_uuid(), current_setting('qa.delivery.store_a')::uuid, current_setting('qa.delivery.customer_a')::uuid,
    30000, 0, 3, 10000, current_date + 30, current_setting('qa.delivery.user_a')::uuid, now())
  returning id into v_app;
  insert into public.sales (store_id, application_id, sale_amount_cents, entry_cents, installment_count, installment_cents, total_installments_cents, created_by)
  values (current_setting('qa.delivery.store_a')::uuid, v_app, 30000, 0, 3, 10000, 30000, current_setting('qa.delivery.user_a')::uuid)
  returning id into v_sale;
  insert into public.installments (store_id, sale_id, installment_number, due_on, amount_cents)
  select current_setting('qa.delivery.store_a')::uuid, v_sale, n, current_date + 30 * n, 10000 from generate_series(1, 3) n;
  select id into v_first from public.installments where sale_id = v_sale and installment_number = 1;

  update public.installments set status = 'paid', paid_at = now(), paid_amount_cents = 10000, paid_method = 'bank' where id = v_first;
  if (select count(*) from public.payment_receipts where installment_id = v_first and status = 'pending') <> 2 then
    raise exception 'payment did not queue one receipt per channel';
  end if;

  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  set local role service_role;
  select * into v_row from public.claim_payment_receipts(array['whatsapp'], 25) c where c.sale_id = v_sale;
  reset role;
  if v_row.receipt_token !~ '^[A-Za-z0-9_-]{43}$' or v_row.open_count <> 2 or v_row.open_cents <> 20000
    or v_row.next_due_on <> current_date + 60 or v_row.paid_method <> 'bank' or v_row.label <> 'parcela 1/3' then
    raise exception 'claim did not return the link and the balance: %', row_to_json(v_row);
  end if;
  if exists (select 1 from public.payment_receipts where token_hash = v_row.receipt_token) then
    raise exception 'the raw token was stored';
  end if;
  v_token := v_row.receipt_token;

  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  v_view := public.payment_receipt_view(v_token);
  if v_view is null or jsonb_array_length(v_view->'payments') <> 1 or (v_view->>'open_count')::int <> 2
    or v_view ? 'customer_cpf' or length(v_view->>'customer_cpf_end') <> 2 then
    raise exception 'receipt view: %', v_view;
  end if;
  if public.payment_receipt_view('x') is not null or public.payment_receipt_view(repeat('A', 43)) is not null then
    raise exception 'an invalid link opened a receipt';
  end if;
  begin
    perform public.claim_payment_receipts(array['email'], 1);
    raise exception 'anonymous claimed receipts';
  exception when insufficient_privilege then null;
  end;
  reset role;
end;
$$;
