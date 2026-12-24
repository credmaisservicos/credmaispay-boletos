CREATE OR REPLACE FUNCTION public.payment_receipt_view(p_token text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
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
end $_$;
