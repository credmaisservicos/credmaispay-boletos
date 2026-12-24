CREATE OR REPLACE FUNCTION private.reconciliation_target(p_kind text, p_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid; v_amount bigint; v_state jsonb; v_label text; v_customer text; v_store_name text;
begin
  if p_kind = 'installment' then
    select i.store_id,i.amount_cents,jsonb_build_object('status',i.status,'amount',i.amount_cents,'charge',i.provider_charge_id,'agreement',i.agreement_id,'sale_status',s.status)
    into v_store,v_amount,v_state from public.installments i join public.sales s on s.id = i.sale_id
    where i.id = p_id and i.status not in ('paid','cancelled') and i.agreement_id is null and s.status = 'active' for update of i,s;
  elsif p_kind = 'agreement_installment' then
    select i.store_id,i.amount_cents,jsonb_build_object('status',i.status,'amount',i.amount_cents,'charge',i.pix_charge_id,'agreement_status',a.status,'sale_status',s.status)
    into v_store,v_amount,v_state from public.agreement_installments i join public.agreements a on a.id = i.agreement_id
      join public.sales s on s.id = a.sale_id where i.id = p_id and i.status = 'open' and a.status = 'active' and s.status = 'active' for update of i,a,s;
  elsif p_kind = 'entry' then
    select s.store_id,s.entry_cents,jsonb_build_object('status',s.status,'entry_status',s.entry_status,'amount',s.entry_cents,'charge',s.entry_charge_id)
    into v_store,v_amount,v_state from public.sales s where s.id = p_id and s.entry_status = 'pending' and s.status = 'active' for update;
  elsif p_kind = 'fee' then
    select f.store_id,f.amount_cents,jsonb_build_object('status',f.status,'amount',f.amount_cents,'charge',f.charge_id)
    into v_store,v_amount,v_state from public.store_fees f where f.id = p_id and f.status = 'open' for update;
  elsif p_kind = 'topup' then
    select t.store_id,t.amount_cents,jsonb_build_object('status',t.status,'amount',t.amount_cents,'charge',t.charge_id)
    into v_store,v_amount,v_state from public.store_credit_topups t where t.id = p_id and t.status = 'open' for update;
  end if;
  if v_store is null then raise exception 'target changed or not payable' using errcode = '22023'; end if;
  if p_kind = 'installment' then
    select 'Parcela ' || i.installment_number::text || ' · ' || a.protocol,c.full_name into v_label,v_customer
    from public.installments i join public.sales s on s.id = i.sale_id join public.applications a on a.id = s.application_id
      join public.customers c on c.id = a.customer_id where i.id = p_id;
  elsif p_kind = 'agreement_installment' then
    select 'Acordo · parcela ' || i.number::text || ' · ' || a.protocol,c.full_name into v_label,v_customer
    from public.agreement_installments i join public.agreements ag on ag.id = i.agreement_id join public.sales s on s.id = ag.sale_id
      join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where i.id = p_id;
  elsif p_kind = 'entry' then
    select 'Entrada · ' || a.protocol,c.full_name into v_label,v_customer from public.sales s
      join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where s.id = p_id;
  elsif p_kind = 'fee' then
    select 'Mensalidade · ' || to_char(f.reference_month,'MM/YYYY') into v_label from public.store_fees f where f.id = p_id;
  else v_label := 'Recarga da loja'; end if;
  select s.name into v_store_name from public.stores s where s.id = v_store;
  return jsonb_build_object('store_id',v_store,'amount_cents',v_amount,'state',v_state,'reference',p_kind || ':' || p_id::text,
    'label',v_label,'customer_name',v_customer,'store_name',v_store_name);
end $$;
