CREATE OR REPLACE FUNCTION public.create_agreement_proposal(p_sale_id uuid, p_installment_ids uuid[], p_discount_bps integer, p_entry_cents bigint, p_installment_count integer, p_first_due_on date, p_total_cents bigint, p_part_cents bigint, p_note text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_sale public.sales;
  v_id uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_original bigint;
  v_late bigint;
  v_total bigint;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_installment_ids is null or cardinality(p_installment_ids) = 0 or p_discount_bps is null or p_discount_bps not between 0 and 10000
    or p_entry_cents is null or p_entry_cents < 0 or p_installment_count is null or p_installment_count not between 1 and 48
    or p_first_due_on is null or p_first_due_on < v_today or p_first_due_on > v_today + 90 or length(coalesce(p_note, '')) > 300 then
    raise exception 'invalid agreement terms' using errcode = '22023';
  end if;
  select * into v_sale from public.sales where id = p_sale_id and status = 'active';
  if not found then raise exception 'sale not active' using errcode = '22023'; end if;
  if (select count(*) from public.installments where id = any(p_installment_ids) and sale_id = v_sale.id and status not in ('paid', 'cancelled'))
    <> cardinality(p_installment_ids) then
    raise exception 'installments must be open and belong to the sale' using errcode = '22023';
  end if;
  select coalesce(sum(i.amount_cents), 0), coalesce(sum(private.late_charges_cents(i.sale_id, i.amount_cents, i.due_on, v_today)), 0)
  into v_original, v_late
  from public.installments i where i.id = any(p_installment_ids);
  v_total := v_original + v_late - round(v_late::numeric * p_discount_bps / 10000)::bigint;
  if p_entry_cents >= v_total then raise exception 'entry must be lower than the total' using errcode = '22023'; end if;
  update public.agreement_proposals set status = 'expired' where sale_id = p_sale_id and status = 'pending';
  insert into public.agreement_proposals (sale_id, store_id, installment_ids, discount_bps, entry_cents, installment_count, first_due_on, total_cents, part_cents, note, created_by)
  values (p_sale_id, v_sale.store_id, p_installment_ids, p_discount_bps, p_entry_cents, p_installment_count, p_first_due_on, v_total,
    ceil((v_total - p_entry_cents)::numeric / p_installment_count)::bigint, nullif(trim(coalesce(p_note, '')), ''), (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;
