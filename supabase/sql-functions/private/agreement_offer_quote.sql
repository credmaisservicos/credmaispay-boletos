CREATE OR REPLACE FUNCTION private.agreement_offer_quote(p_sale_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_settings public.platform_settings;
  v_sale record;
  v_ids uuid[];
  v_original bigint;
  v_late bigint;
  v_oldest date;
  v_discount_bps integer;
  v_discount bigint;
  v_total bigint;
  v_options jsonb;
begin
  select * into v_settings from public.platform_settings where singleton;
  if not coalesce(v_settings.agreement_offers_enabled, false) then return null; end if;
  select s.id, s.store_id, s.application_id, a.protocol, a.sale_description into v_sale
  from public.sales s join public.applications a on a.id = s.application_id
  where s.id = p_sale_id and s.status = 'active'
    and not exists (select 1 from public.agreements g where g.sale_id = s.id and g.status = 'active');
  if not found then return null; end if;
  select array_agg(i.id order by i.installment_number), sum(i.amount_cents), sum(private.late_charges_cents(i.sale_id, i.amount_cents, i.due_on, v_today)), min(i.due_on)
  into v_ids, v_original, v_late, v_oldest
  from public.installments i
  where i.sale_id = v_sale.id and i.status not in ('paid', 'cancelled') and i.agreement_id is null and i.due_on < v_today;
  if v_ids is null or v_today - v_oldest > v_settings.agreement_offer_max_overdue_days then return null; end if;
  v_discount_bps := least(v_settings.agreement_offer_discount_bps, v_settings.agreement_max_discount_bps);
  v_discount := round(v_late::numeric * v_discount_bps / 10000)::bigint;
  v_total := v_original + v_late - v_discount;
  select jsonb_agg(jsonb_build_object('count', n, 'part_cents', ceil(v_total::numeric / n)::bigint) order by n) into v_options
  from generate_series(2, v_settings.agreement_offer_max_installments) as n
  where ceil(v_total::numeric / n) >= v_settings.agreement_offer_min_part_cents;
  if v_options is null then return null; end if;
  return jsonb_build_object(
    'sale_id', v_sale.id, 'store_id', v_sale.store_id, 'application_id', v_sale.application_id, 'protocol', v_sale.protocol, 'product', v_sale.sale_description,
    'installment_ids', to_jsonb(v_ids), 'installments', cardinality(v_ids), 'original_cents', v_original, 'late_charges_cents', v_late,
    'discount_bps', v_discount_bps, 'discount_cents', v_discount, 'total_cents', v_total, 'first_due_on', v_today + 7, 'options', v_options);
end;
$$;
