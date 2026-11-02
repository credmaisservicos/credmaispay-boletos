-- claim_payment_receipts failed on every run with 42702: "channel" in the inner select clashed with the
-- function's output column of the same name. Columns are now qualified; behavior is unchanged.
create or replace function public.claim_payment_receipts(p_channels text[], p_limit integer default 25)
returns table (receipt_id uuid, channel text, customer_email text, customer_phone text, customer_name text,
  amount_cents bigint, paid_amount_cents bigint, label text, protocol text)
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.payment_receipts pr set status = 'expired' where pr.status = 'pending' and pr.created_at < now() - interval '2 days';
  update public.payment_receipts pr set status = 'failed', last_error_code = 'delivery_result_unknown' where pr.status = 'sending' and pr.created_at < now() - interval '1 hour';
  return query
  with claimed as (
    update public.payment_receipts r set status = 'sending'
    where r.id in (
      select p.id from public.payment_receipts p
      where p.status = 'pending' and p.channel = any(p_channels)
      order by p.created_at limit least(greatest(coalesce(p_limit, 25), 1), 100) for update skip locked
    )
    returning r.id, r.channel as receipt_channel, r.installment_id, r.agreement_installment_id, r.store_id
  )
  select c.id, c.receipt_channel, cu.email, cu.phone, cu.full_name,
    coalesce(i.amount_cents, ai.amount_cents), coalesce(i.paid_amount_cents, ai.paid_amount_cents),
    case when i.id is not null then 'parcela ' || i.installment_number || '/' || s.installment_count
         else case when ai.is_entry then 'entrada do acordo' else 'parcela ' || ai.number || ' do acordo' end end,
    a.protocol
  from claimed c
  left join public.installments i on i.id = c.installment_id
  left join public.agreement_installments ai on ai.id = c.agreement_installment_id
  left join public.agreements ag on ag.id = ai.agreement_id
  join public.sales s on s.id = coalesce(i.sale_id, ag.sale_id)
  join public.applications a on a.id = s.application_id
  join public.customers cu on cu.id = a.customer_id;
end $$;
