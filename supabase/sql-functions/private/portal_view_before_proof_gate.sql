CREATE OR REPLACE FUNCTION private.portal_view_before_proof_gate(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_link public.customer_portal_links;
  v_sale public.sales;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_result jsonb;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return null; end if;
  select * into v_link from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and revoked_at is null and expires_at > now();
  if not found then return null; end if;
  select * into v_sale from public.sales where id = v_link.sale_id;
  update public.customer_portal_links set last_viewed_at = now(), view_count = view_count + 1 where id = v_link.id;

  select jsonb_build_object(
    'customer_first_name', split_part(c.full_name, ' ', 1),
    'protocol', a.protocol,
    'description', a.sale_description,
    'store_name', st.name,
    'store_phone', st.phone,
    'sale_status', v_sale.status,
    'sale_amount_cents', v_sale.sale_amount_cents,
    'entry_cents', v_sale.entry_cents,
    'entry_status', v_sale.entry_status,
    'entry_charge_method', coalesce(v_sale.entry_charge_method, 'customer_pix'),
    'entry_paid_at', v_sale.entry_paid_at,
    'entry_pix', case when v_sale.entry_status = 'pending' and v_sale.entry_charge_expires_at > now() and coalesce(v_sale.entry_charge_method, 'customer_pix') in ('customer_pix', 'card') then v_sale.entry_pix_copy_paste end,
    'entry_pix_expires_at', case when v_sale.entry_status = 'pending' and v_sale.entry_charge_expires_at > now() and coalesce(v_sale.entry_charge_method, 'customer_pix') in ('customer_pix', 'card') then v_sale.entry_charge_expires_at end,
    'installment_count', v_sale.installment_count,
    'payment_frequency', v_sale.payment_frequency,
    'late_fee_bps', coalesce(v_sale.late_fee_bps,0),
    'late_interest_monthly_bps', coalesce(v_sale.late_interest_monthly_bps,0),
    'beneficiary_legal_name', s.beneficiary_legal_name,
    'beneficiary_cnpj', s.beneficiary_cnpj,
    'support_phone', s.support_phone,
    'support_email', s.support_email,
    'today', v_today,
    'installments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'number', i.installment_number,
        'due_on', i.due_on,
        'amount_cents', i.amount_cents,
        'status', i.status,
        'paid_at', i.paid_at,
        'has_boleto_charge', (i.provider_charge_id is not null and i.pix_copy_paste is null),
        'paid_amount_cents', i.paid_amount_cents,
        'boleto_url', case when i.status not in ('paid', 'cancelled') then i.boleto_url end,
        'digitable_line', case when i.status not in ('paid', 'cancelled') then i.digitable_line end,
        'updated_cents', case when i.status not in ('paid', 'cancelled') and i.due_on < v_today
          then i.amount_cents + private.late_charges_cents(i.sale_id, i.amount_cents, i.due_on, v_today) end
      ) order by i.installment_number)
      from public.installments i where i.sale_id = v_sale.id and i.agreement_id is null
    ), '[]'::jsonb),
    'agreement', (
      select jsonb_build_object('total_cents', a.total_cents, 'installment_count', (select count(*) from public.agreement_installments x where x.agreement_id = a.id),
        'installments', coalesce((select jsonb_agg(jsonb_build_object(
          'number', ai.number, 'is_entry', ai.is_entry, 'due_on', ai.due_on, 'amount_cents', ai.amount_cents, 'status', ai.status, 'paid_at', ai.paid_at,
          'paid_amount_cents', ai.paid_amount_cents,
          'boleto_url', case when ai.status = 'open' then ai.boleto_url end,
          'digitable_line', case when ai.status = 'open' then ai.digitable_line end,
          'updated_cents', case when ai.status = 'open' and ai.due_on < v_today then ai.amount_cents + private.late_charges_cents(v_sale.id, ai.amount_cents, ai.due_on, v_today) end
        ) order by ai.number) from public.agreement_installments ai where ai.agreement_id = a.id), '[]'::jsonb))
      from public.agreements a where a.sale_id = v_sale.id and a.status in ('active', 'completed')
      order by a.created_at desc limit 1
    )
  ) into v_result
  from public.applications a
  join public.customers c on c.id = a.customer_id
  join public.stores st on st.id = v_sale.store_id
  cross join public.platform_settings s
  where a.id = v_sale.application_id and s.singleton;
  return v_result;
end;
$_$;
