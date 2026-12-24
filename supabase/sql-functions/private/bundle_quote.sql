CREATE OR REPLACE FUNCTION private.bundle_quote(p_sale_id uuid, p_numbers integer[]) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_numbers integer[]; v_sale record; v_items jsonb; v_ids uuid[]; v_total bigint; v_count integer;
  v_charge public.installment_bundles; v_last text;
begin
  select array_agg(distinct n order by n) into v_numbers from unnest(p_numbers) as n where n between 1 and 48;
  if p_numbers is null or v_numbers is null or cardinality(v_numbers) <> cardinality(p_numbers) or cardinality(v_numbers) < 2 then return null; end if;
  select s.id, a.protocol, c.full_name, c.cpf, c.email into v_sale
  from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id
  where s.id=p_sale_id and s.status='active';
  if not found
    or private.customer_payment_proof_pending(p_sale_id)
    or exists(select 1 from public.sale_payoffs p where p.sale_id=p_sale_id and p.status='open' and p.charge_expires_at>now()) then return null; end if;
  select jsonb_agg(jsonb_build_object('installment_id',x.id,'installment_number',x.installment_number,'due_on',x.due_on,
           'amount_cents',x.amount_cents,'late_charges_cents',x.late,'pay_cents',x.amount_cents+x.late) order by x.installment_number),
         array_agg(x.id order by x.installment_number),sum(x.amount_cents+x.late),count(*)
    into v_items,v_ids,v_total,v_count
  from (
    select i.id,i.installment_number,i.due_on,i.amount_cents,private.late_charges_cents(i.sale_id, i.amount_cents,i.due_on,v_today) as late
    from public.installments i
    where i.sale_id=v_sale.id and i.installment_number=any(v_numbers)
      and private.installment_bundle_eligible(i, v_today)
  ) x;
  if v_count is distinct from cardinality(v_numbers) then return null; end if;
  select * into v_charge from public.installment_bundles
  where sale_id=v_sale.id and status='open' and installment_ids=v_ids and amount_cents=v_total and charge_expires_at>now();
  if not found and exists(select 1 from public.installment_bundles where sale_id=v_sale.id and status='open' and charge_expires_at>now()) then return null; end if;
  select charge_id into v_last from public.installment_bundles where sale_id=v_sale.id and installment_ids=v_ids order by created_at desc limit 1;
  return jsonb_build_object(
    'sale_id',v_sale.id,'protocol',v_sale.protocol,'payer_name',v_sale.full_name,'payer_cpf',v_sale.cpf,'payer_email',v_sale.email,
    'numbers',to_jsonb(v_numbers),'items',v_items,'amount_cents',v_total,'last_charge_id',v_last,
    'pix_copy_paste',v_charge.pix_copy_paste,'pix_expires_at',v_charge.charge_expires_at);
end;
$$;
