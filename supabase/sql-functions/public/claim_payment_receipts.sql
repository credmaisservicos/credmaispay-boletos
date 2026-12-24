CREATE OR REPLACE FUNCTION public.claim_payment_receipts(p_channels text[], p_limit integer DEFAULT 25) RETURNS TABLE(receipt_id uuid, channel text, customer_email text, customer_phone text, customer_name text, amount_cents bigint, paid_amount_cents bigint, label text, protocol text, sale_id uuid, paid_at timestamp with time zone, paid_method text, open_count integer, open_cents bigint, next_due_on date, next_amount_cents bigint, receipt_token text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
