CREATE OR REPLACE FUNCTION private.customer_sale_payoff_before_proof_reconciliation(p_token text, p_sale_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_cpf text := private.customer_session_cpf(p_token);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_sale record; v_items jsonb; v_original bigint; v_discount bigint; v_charge public.sale_payoffs; v_last_charge text;
begin
  if v_cpf is null then raise exception 'session required' using errcode = '42501'; end if;
  select s.id, a.protocol, c.full_name, c.cpf, c.email into v_sale
  from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
  where s.id = p_sale_id and c.cpf = v_cpf and s.status = 'active'
    and not exists (select 1 from public.agreements g where g.sale_id = s.id and g.status = 'active')
    and not exists (
      select 1 from public.installments i where i.sale_id = s.id and i.status not in ('paid','cancelled') and i.agreement_id is null
        and (i.boleto_url is not null or i.digitable_line is not null
          or (i.provider_charge_id is not null and i.pix_copy_paste is null)
          or (i.pix_copy_paste is not null and i.pix_expires_at > now()))
    )
    and not exists(select 1 from public.installment_bundles b where b.sale_id=s.id and b.status='open' and b.charge_expires_at>now())
    and not exists(select 1 from public.customer_requests r where r.sale_id=s.id and r.kind='comprovante' and r.status='open');
  if not found then return null; end if;
  select jsonb_agg(to_jsonb(p) order by p.installment_number),sum(p.amount_cents+p.late_charges_cents),sum(p.discount_cents)
  into v_items,v_original,v_discount from private.sale_payoff_items(v_sale.id,v_today) p;
  if v_items is null then return null; end if;
  select * into v_charge from public.sale_payoffs where sale_id=v_sale.id and status='open'
    and amount_cents=v_original-v_discount and charge_expires_at>now();
  select charge_id into v_last_charge from public.sale_payoffs where sale_id=v_sale.id order by created_at desc limit 1;
  return jsonb_build_object('sale_id',v_sale.id,'protocol',v_sale.protocol,'payer_name',v_sale.full_name,'payer_cpf',v_sale.cpf,'payer_email',v_sale.email,
    'original_cents',v_original,'discount_cents',v_discount,'amount_cents',v_original-v_discount,'items',v_items,
    'last_charge_id',v_last_charge,'pix_copy_paste',v_charge.pix_copy_paste,'pix_expires_at',v_charge.charge_expires_at);
end;
$$;
