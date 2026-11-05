-- Keep customer-request lookups indexed and avoid returning each historical contract body on every app page.
create index if not exists customer_requests_cpf_created_idx
  on public.customer_requests (cpf, created_at desc);

create or replace function public.customer_overview(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token); v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_result jsonb;
begin
  if v_cpf is null then return null; end if;
  select jsonb_build_object(
    'cpf', v_cpf,
    'name', (select c.full_name from public.customers c where c.cpf = v_cpf order by c.updated_at desc limit 1),
    'today', v_today,
    'late_fee_bps', (select late_fee_bps from public.platform_settings where singleton),
    'late_interest_monthly_bps', (select late_interest_monthly_bps from public.platform_settings where singleton),
    'support', (select jsonb_build_object('phone', nullif(support_phone, ''), 'email', nullif(support_email, ''), 'legal_name', nullif(beneficiary_legal_name, '')) from public.platform_settings where singleton),
    'purchases', coalesce((
      select jsonb_agg(jsonb_build_object(
        'sale_id', s.id, 'protocol', a.protocol, 'product', coalesce(nullif(a.sale_description, ''), 'Compra no crediário'),
        'store', st.name, 'store_phone', st.phone, 'created_at', s.created_at, 'status', s.status,
        'sale_amount_cents', s.sale_amount_cents, 'entry_cents', s.entry_cents, 'entry_status', s.entry_status, 'entry_paid_at', s.entry_paid_at,
        'entry_pix', case when s.entry_status = 'pending' and s.entry_charge_expires_at > now() then s.entry_pix_copy_paste end,
        'installment_count', s.installment_count, 'frequency', s.payment_frequency, 'addon_rate_bps', s.addon_rate_bps, 'total_installments_cents', s.total_installments_cents,
        'contract', (select jsonb_build_object('status', sc.status, 'accepted_at', sc.accepted_at, 'sha256', sc.body_sha256) from public.sale_contracts sc where sc.sale_id = s.id and sc.status <> 'cancelled'),
        'installments', coalesce((select jsonb_agg(jsonb_build_object(
          'number', i.installment_number, 'due_on', i.due_on, 'amount_cents', i.amount_cents, 'status', i.status, 'paid_at', i.paid_at,
          'paid_amount_cents', i.paid_amount_cents, 'renegotiated', i.agreement_id is not null,
          'boleto_url', case when i.status not in ('paid', 'cancelled') then i.boleto_url end, 'digitable_line', case when i.status not in ('paid', 'cancelled') then i.digitable_line end,
          'updated_cents', case when i.status not in ('paid', 'cancelled') and i.due_on < v_today then i.amount_cents + private.late_charges_cents(i.amount_cents, i.due_on, v_today) end
        ) order by i.installment_number) from public.installments i where i.sale_id = s.id), '[]'::jsonb),
        'agreement', (select jsonb_build_object('total_cents', ag.total_cents, 'status', ag.status, 'created_at', ag.created_at, 'installments', coalesce((select jsonb_agg(jsonb_build_object(
            'number', ai.number, 'is_entry', ai.is_entry, 'due_on', ai.due_on, 'amount_cents', ai.amount_cents, 'status', ai.status, 'paid_at', ai.paid_at,
            'paid_amount_cents', ai.paid_amount_cents,
            'boleto_url', case when ai.status = 'open' then ai.boleto_url end, 'digitable_line', case when ai.status = 'open' then ai.digitable_line end,
            'updated_cents', case when ai.status = 'open' and ai.due_on < v_today then ai.amount_cents + private.late_charges_cents(ai.amount_cents, ai.due_on, v_today) end
          ) order by ai.number) from public.agreement_installments ai where ai.agreement_id = ag.id), '[]'::jsonb))
          from public.agreements ag where ag.sale_id = s.id and ag.status <> 'cancelled' order by ag.created_at desc limit 1)
      ) order by s.created_at desc)
      from public.customers c
      join public.applications a on a.customer_id = c.id
      join public.sales s on s.application_id = a.id
      join public.stores st on st.id = s.store_id
      where c.cpf = v_cpf), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'message', r.message, 'status', r.status, 'response', r.response, 'created_at', r.created_at, 'responded_at', r.responded_at, 'sale_id', r.sale_id, 'protocol', (select a.protocol from public.sales s join public.applications a on a.id = s.application_id where s.id = r.sale_id)) order by r.created_at desc) from public.customer_requests r where r.cpf = v_cpf), '[]'::jsonb)
  ) into v_result;
  return v_result;
end; $$;
