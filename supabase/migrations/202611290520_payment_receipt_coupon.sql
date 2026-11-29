-- Payment receipt ("cupom"): the "payment received" message now carries the payment date, the method, what is
-- left of the purchase and a private link to a printable receipt. The link token is random and only its hash
-- is stored; the receipt page reads it through payment_receipt_view (no login, no CPF digits, 1 year validity).
alter table public.payment_receipts add column token_hash text unique;

drop function public.claim_payment_receipts(text[], integer);
create function public.claim_payment_receipts(p_channels text[], p_limit integer default 25)
returns table (receipt_id uuid, channel text, customer_email text, customer_phone text, customer_name text,
  amount_cents bigint, paid_amount_cents bigint, label text, protocol text,
  sale_id uuid, paid_at timestamptz, paid_method text, open_count integer, open_cents bigint,
  next_due_on date, next_amount_cents bigint, receipt_token text)
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.payment_receipts pr set status = 'expired' where pr.status = 'pending' and pr.created_at < now() - interval '2 days';
  update public.payment_receipts pr set status = 'failed', last_error_code = 'delivery_result_unknown' where pr.status = 'sending' and pr.created_at < now() - interval '1 hour';
  return query
  with picked as (
    select p.id, translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_') as token
    from public.payment_receipts p
    where p.status = 'pending' and p.channel = any(p_channels)
    order by p.created_at limit least(greatest(coalesce(p_limit, 25), 1), 100) for update skip locked
  ), claimed as (
    update public.payment_receipts r set status = 'sending', token_hash = encode(extensions.digest(pk.token, 'sha256'), 'hex')
    from picked pk where r.id = pk.id
    returning r.id, r.channel as receipt_channel, r.installment_id, r.agreement_installment_id, pk.token
  ), base as (
    select c.*, coalesce(i.sale_id, ag.sale_id) as sid, i.installment_number, ai.number as agreement_number, ai.is_entry,
      coalesce(i.amount_cents, ai.amount_cents) as amount, coalesce(i.paid_amount_cents, ai.paid_amount_cents) as paid_amount,
      coalesce(i.paid_at, ai.paid_at) as paid_on, coalesce(i.paid_method, ai.paid_method) as method
    from claimed c
    left join public.installments i on i.id = c.installment_id
    left join public.agreement_installments ai on ai.id = c.agreement_installment_id
    left join public.agreements ag on ag.id = ai.agreement_id
  )
  select b.id, b.receipt_channel, cu.email, cu.phone, cu.full_name, b.amount, b.paid_amount,
    case when b.installment_number is not null then 'parcela ' || b.installment_number || '/' || s.installment_count
         when b.is_entry then 'entrada do acordo' else 'parcela ' || b.agreement_number || ' do acordo' end,
    a.protocol, s.id, b.paid_on, b.method, o.open_count, o.open_cents, o.next_due_on, o.next_amount_cents, b.token
  from base b
  join public.sales s on s.id = b.sid
  join public.applications a on a.id = s.application_id
  join public.customers cu on cu.id = a.customer_id
  cross join lateral private.sale_open_balance(s.id) o;
end $$;

-- What the customer still owes on a sale: open installments not replaced by an agreement plus open agreement installments.
create function private.sale_open_balance(p_sale_id uuid)
returns table (open_count integer, open_cents bigint, next_due_on date, next_amount_cents bigint)
language sql stable security definer set search_path = '' as $$
  with open_items as (
    select i.due_on, i.amount_cents from public.installments i
    where i.sale_id = p_sale_id and i.agreement_id is null and i.status not in ('paid', 'cancelled')
    union all
    select ai.due_on, ai.amount_cents from public.agreement_installments ai
    join public.agreements ag on ag.id = ai.agreement_id and ag.status = 'active'
    where ag.sale_id = p_sale_id and ai.status = 'open'
  ), next_item as (select due_on, amount_cents from open_items order by due_on limit 1)
  select count(*)::integer, coalesce(sum(amount_cents), 0)::bigint,
    (select due_on from next_item), (select amount_cents from next_item)
  from open_items;
$$;
revoke all on function private.sale_open_balance(uuid) from public, anon, authenticated;

-- Printable receipt behind the private link: every payment of the purchase registered on the same day as this one.
create function public.payment_receipt_view(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_receipt public.payment_receipts; v_sale public.sales; v_day date; v_result jsonb;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return null; end if;
  select * into v_receipt from public.payment_receipts r
  where r.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and r.created_at > now() - interval '1 year';
  if not found then return null; end if;
  select s.* into v_sale from public.sales s where s.id = coalesce(
    (select i.sale_id from public.installments i where i.id = v_receipt.installment_id),
    (select ag.sale_id from public.agreement_installments ai join public.agreements ag on ag.id = ai.agreement_id where ai.id = v_receipt.agreement_installment_id));
  if not found then return null; end if;
  v_day := (coalesce((select i.paid_at from public.installments i where i.id = v_receipt.installment_id),
    (select ai.paid_at from public.agreement_installments ai where ai.id = v_receipt.agreement_installment_id), v_receipt.created_at) at time zone 'America/Sao_Paulo')::date;
  select jsonb_build_object(
    'customer_first_name', split_part(cu.full_name, ' ', 1),
    'customer_cpf_end', right(cu.cpf, 2),
    'store_name', st.name, 'protocol', a.protocol, 'description', a.sale_description,
    'installment_count', v_sale.installment_count,
    'beneficiary_name', ps.beneficiary_legal_name, 'beneficiary_cnpj', ps.beneficiary_cnpj,
    'support_phone', ps.support_phone, 'support_email', ps.support_email,
    'payments', coalesce((select jsonb_agg(p order by p->>'paid_at', p->>'label') from (
        select jsonb_build_object('label', 'Parcela ' || i.installment_number || '/' || v_sale.installment_count, 'due_on', i.due_on,
          'amount_cents', i.amount_cents, 'paid_amount_cents', coalesce(i.paid_amount_cents, i.amount_cents), 'paid_at', i.paid_at, 'paid_method', i.paid_method) as p
        from public.installments i
        where i.sale_id = v_sale.id and i.status = 'paid' and (i.paid_at at time zone 'America/Sao_Paulo')::date = v_day
        union all
        select jsonb_build_object('label', case when ai.is_entry then 'Entrada do acordo' else 'Parcela ' || ai.number || ' do acordo' end, 'due_on', ai.due_on,
          'amount_cents', ai.amount_cents, 'paid_amount_cents', coalesce(ai.paid_amount_cents, ai.amount_cents), 'paid_at', ai.paid_at, 'paid_method', ai.paid_method)
        from public.agreement_installments ai join public.agreements ag on ag.id = ai.agreement_id
        where ag.sale_id = v_sale.id and ai.status = 'paid' and (ai.paid_at at time zone 'America/Sao_Paulo')::date = v_day
      ) payments), '[]'::jsonb),
    'open_count', o.open_count, 'open_cents', o.open_cents, 'next_due_on', o.next_due_on, 'next_amount_cents', o.next_amount_cents)
  into v_result
  from public.applications a
  join public.customers cu on cu.id = a.customer_id
  join public.stores st on st.id = v_sale.store_id
  cross join public.platform_settings ps
  cross join lateral private.sale_open_balance(v_sale.id) o
  where a.id = v_sale.application_id and ps.singleton;
  return v_result;
end $$;

revoke all on function public.claim_payment_receipts(text[], integer), public.payment_receipt_view(text) from public, anon, authenticated;
grant execute on function public.claim_payment_receipts(text[], integer) to service_role;
grant execute on function public.payment_receipt_view(text) to anon, authenticated;

notify pgrst, 'reload schema';
