-- Additive customer/portal payment payload. Keep the session refresh, token checks and existing response fields.
-- Boleto detection matches the central installment Pix authorizer, even before URL/line registration.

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
          'has_boleto_charge', (i.provider_charge_id is not null and i.pix_copy_paste is null),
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

create or replace function public.portal_view(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
    'entry_paid_at', v_sale.entry_paid_at,
    'entry_pix', case when v_sale.entry_status = 'pending' and v_sale.entry_charge_expires_at > now() then v_sale.entry_pix_copy_paste end,
    'entry_pix_expires_at', case when v_sale.entry_status = 'pending' and v_sale.entry_charge_expires_at > now() then v_sale.entry_charge_expires_at end,
    'installment_count', v_sale.installment_count,
    'payment_frequency', v_sale.payment_frequency,
    'late_fee_bps', s.late_fee_bps,
    'late_interest_monthly_bps', s.late_interest_monthly_bps,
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
          then i.amount_cents + private.late_charges_cents(i.amount_cents, i.due_on, v_today) end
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
          'updated_cents', case when ai.status = 'open' and ai.due_on < v_today then ai.amount_cents + private.late_charges_cents(ai.amount_cents, ai.due_on, v_today) end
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
$$;

-- This link grants access only to its own sale. No browser-supplied sale or installment UUID is accepted.
create function public.portal_agreement_pix_target(p_token text, p_number integer)
returns table (
  agreement_installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text,
  charge_id text, pix_copy_paste text, pix_expires_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sale_id uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'link required' using errcode = '42501'; end if;
  select sale_id into v_sale_id from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if v_sale_id is null then raise exception 'link required' using errcode = '42501'; end if;
  if p_number is null or p_number not between 1 and 360 then return; end if;
  return query
    select ai.id,
           (ai.amount_cents + case when ai.due_on < v_today then private.late_charges_cents(ai.amount_cents, ai.due_on, v_today) else 0 end)::bigint,
           a.protocol, c.full_name, c.cpf, c.email, ai.pix_charge_id, ai.pix_copy_paste, ai.pix_expires_at
    from public.agreement_installments ai
    join public.agreements ag on ag.id = ai.agreement_id
    join public.sales s on s.id = ag.sale_id
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where s.id = v_sale_id and ai.number = p_number and s.status = 'active'
      and ag.status = 'active' and ai.status = 'open';
end;
$$;

-- Preserve the existing public-key RPC access; all returned debt is session/token-authorized above.
revoke all on function public.customer_overview(text), public.portal_view(text) from public, anon, authenticated;
grant execute on function public.customer_overview(text), public.portal_view(text) to anon, authenticated;
revoke all on function public.portal_agreement_pix_target(text, integer) from public, anon, authenticated;
grant execute on function public.portal_agreement_pix_target(text, integer) to anon, authenticated;

notify pgrst, 'reload schema';
