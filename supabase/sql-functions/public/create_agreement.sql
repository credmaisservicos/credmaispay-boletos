CREATE OR REPLACE FUNCTION public.create_agreement(p_sale_id uuid, p_installment_ids uuid[], p_discount_bps integer, p_entry_cents bigint, p_installment_count integer, p_first_due_on date, p_note text DEFAULT NULL::text, p_charges_on date DEFAULT NULL::date, p_reservation_id uuid DEFAULT NULL::uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_sale public.sales;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_charges_on date;
  v_item record;
  v_original bigint := 0;
  v_late bigint := 0;
  v_share bigint := 0;
  v_discount bigint;
  v_total bigint;
  v_rest bigint;
  v_part bigint;
  v_remainder bigint;
  v_agreement uuid;
  v_offset integer;
  v_numbers integer[];
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  -- Late fees as of p_charges_on (the day of an accepted proposal, at most 5 days ago); default today.
  v_charges_on := least(v_today, greatest(coalesce(p_charges_on, v_today), v_today - 5));
  if p_installment_ids is null or cardinality(p_installment_ids) = 0 or p_discount_bps is null or p_discount_bps not between 0 and 10000
    or p_entry_cents is null or p_entry_cents < 0 or p_installment_count is null or p_installment_count not between 1 and 48
    or p_first_due_on is null or p_first_due_on < v_today or p_first_due_on > v_today + 90 or length(coalesce(p_note, '')) > 300 then
    raise exception 'invalid agreement terms' using errcode = '22023';
  end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or v_sale.status <> 'active' or v_sale.cancellation_pending_at>now()-interval '10 minutes' then raise exception 'sale not active' using errcode = '22023'; end if;
  if exists (select 1 from public.agreements where sale_id = v_sale.id and status = 'active') then
    raise exception 'sale already has an active agreement' using errcode = '22023';
  end if;
  v_numbers:=private.agreement_installment_numbers(p_sale_id,p_installment_ids);
  if v_numbers is null or private.agreement_payment_blocked(p_sale_id,p_installment_ids,false) then
    raise exception 'agreement has unsettled payment instructions' using errcode='22023';
  end if;
  if (p_reservation_id is null and exists(select 1 from public.sale_payment_creations where sale_id=p_sale_id and expires_at>now()))
    or (p_reservation_id is not null and not exists(select 1 from public.sale_payment_creations
      where sale_id=p_sale_id and kind='agreement' and reservation_id=p_reservation_id and expires_at>now()
        and agreement_actor_id=(select auth.uid()) and bundle_numbers=v_numbers)) then
    raise exception 'agreement payment reservation changed' using errcode='55P03';
  end if;
  if (select count(*) from public.installments where id = any(p_installment_ids) and sale_id = v_sale.id and status not in ('paid', 'cancelled'))
    <> cardinality(p_installment_ids) then
    raise exception 'installments must be open and belong to the sale' using errcode = '22023';
  end if;

  insert into public.agreements (store_id, sale_id, original_cents, late_charges_cents, discount_cents, total_cents, entry_cents, installment_count, store_share_cents, note, created_by)
  values (v_sale.store_id, v_sale.id, 1, 0, 0, 1, 0, p_installment_count, 0, nullif(trim(p_note), ''), (select auth.uid()))
  returning id into v_agreement;

  for v_item in
    select i.id, i.status, i.amount_cents, i.due_on, r.before_cents, r.upto_cents
    from public.installments i cross join lateral private.installment_principal_range(i.id) r
    where i.id = any(p_installment_ids) order by i.installment_number
    for update of i
  loop
    insert into public.agreement_items (agreement_id, installment_id, previous_status, amount_cents, late_charges_cents, store_share_cents)
    values (v_agreement, v_item.id, v_item.status, v_item.amount_cents,
      private.late_charges_cents(v_sale.id, v_item.amount_cents, v_item.due_on, v_charges_on),
      private.net_payout_cents(v_sale.id, v_sale.entry_cents + v_item.before_cents, v_sale.entry_cents + v_item.upto_cents));
    update public.installments set status = 'cancelled', agreement_id = v_agreement where id = v_item.id;
    update public.notification_jobs set status = 'cancelled', updated_at = now() where installment_id = v_item.id and status = 'scheduled';
  end loop;
  select sum(amount_cents), sum(late_charges_cents), sum(store_share_cents) into v_original, v_late, v_share
  from public.agreement_items where agreement_id = v_agreement;

  v_discount := round(v_late::numeric * p_discount_bps / 10000)::bigint;
  v_total := v_original + v_late - v_discount;
  if p_entry_cents >= v_total then raise exception 'entry must be lower than the total' using errcode = '22023'; end if;
  update public.agreements set original_cents = v_original, late_charges_cents = v_late, discount_cents = v_discount,
    total_cents = v_total, entry_cents = p_entry_cents, store_share_cents = v_share
  where id = v_agreement;

  v_offset := 0;
  if p_entry_cents > 0 then
    insert into public.agreement_installments (agreement_id, store_id, number, is_entry, due_on, amount_cents)
    values (v_agreement, v_sale.store_id, 1, true, v_today, p_entry_cents);
    v_offset := 1;
  end if;
  v_rest := v_total - p_entry_cents;
  v_part := v_rest / p_installment_count;
  v_remainder := v_rest - v_part * p_installment_count;
  insert into public.agreement_installments (agreement_id, store_id, number, due_on, amount_cents)
  select v_agreement, v_sale.store_id, v_offset + n,
    (p_first_due_on + make_interval(months => n - 1))::date,
    v_part + case when n <= v_remainder then 1 else 0 end
  from generate_series(1, p_installment_count) as s(n);

  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'agreement.created',
    jsonb_build_object('agreement_id', v_agreement, 'installments', cardinality(p_installment_ids), 'total_cents', v_total,
      'discount_cents', v_discount, 'store_share_cents', v_share));
  delete from public.sale_payment_creations where reservation_id=p_reservation_id;
  return v_agreement;
end;
$$;
