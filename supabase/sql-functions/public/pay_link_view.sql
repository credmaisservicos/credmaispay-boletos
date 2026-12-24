CREATE OR REPLACE FUNCTION public.pay_link_view(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_sale_id uuid := private.payment_link_sale(p_token);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_result jsonb;
begin
  if v_sale_id is null then return null; end if;
  update public.payment_links set last_viewed_at = now(), view_count = view_count + 1
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  with payment_state as materialized (
    select private.customer_payment_proof_pending(v_sale_id) as paused,
      exists (select 1 from public.sale_payoffs p where p.sale_id = v_sale_id and p.status = 'open' and p.charge_expires_at > now()) as has_payoff
  ), items as (
    select i.installment_number as number, i.due_on, i.amount_cents,
           (i.amount_cents + case when i.due_on < v_today then private.late_charges_cents(i.sale_id, i.amount_cents, i.due_on, v_today) else 0 end)::bigint as updated_cents,
           case when not state.paused and i.boleto_url ~ '^https://' then i.boleto_url end as boleto_url,
           case when not state.paused then i.digitable_line end as digitable_line,
           (not state.paused and (i.boleto_url is not null or i.digitable_line is not null
             or (i.provider_charge_id is not null and i.pix_copy_paste is null))) as has_boleto_charge,
           (not state.paused and not state.has_payoff and private.installment_bundle_eligible(i, v_today) is true) as bundle_eligible
    from public.installments i
    cross join payment_state state
    where i.sale_id = v_sale_id and i.status not in ('paid', 'cancelled') and i.agreement_id is null
  ), agreement_items as (
    select ai.number, ai.is_entry, ai.due_on, ai.amount_cents,
           (ai.amount_cents + case when ai.due_on < v_today then private.late_charges_cents(v_sale_id, ai.amount_cents, ai.due_on, v_today) else 0 end)::bigint as updated_cents,
           case when not state.paused and ai.boleto_url ~ '^https://' then ai.boleto_url end as boleto_url,
           case when not state.paused then ai.digitable_line end as digitable_line
    from public.agreement_installments ai
    join public.agreements ag on ag.id = ai.agreement_id
    cross join payment_state state
    where ag.sale_id = v_sale_id and ag.status = 'active' and ai.status = 'open'
  )
  select jsonb_build_object(
    'customer_first_name', split_part(c.full_name, ' ', 1), 'protocol', a.protocol, 'description', a.sale_description,
    'store_name', st.name, 'today', v_today, 'payment_paused', state.paused,
    'late_fee_bps', coalesce(s.late_fee_bps,0), 'late_interest_monthly_bps', coalesce(s.late_interest_monthly_bps,0),
    'support_phone', ps.support_phone, 'support_email', ps.support_email,
    'installments', coalesce((select jsonb_agg(to_jsonb(x) order by x.number) from items x), '[]'::jsonb),
    'agreement_installments', coalesce((select jsonb_agg(to_jsonb(y) order by y.number) from agreement_items y), '[]'::jsonb),
    'open_cents', (select coalesce(sum(x.updated_cents), 0) from items x) + (select coalesce(sum(y.updated_cents), 0) from agreement_items y),
    'overdue_count', (select count(*) from items x where x.due_on < v_today)
  ) into v_result
  from public.sales s
  join public.applications a on a.id = s.application_id
  join public.customers c on c.id = a.customer_id
  join public.stores st on st.id = s.store_id
  cross join public.platform_settings ps
  cross join payment_state state
  where s.id = v_sale_id and s.id = private.payment_link_sale(p_token) and ps.singleton;
  return v_result;
end;
$$;
