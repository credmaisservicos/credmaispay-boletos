CREATE OR REPLACE FUNCTION private.case_followup_balance(p_sale_id uuid) RETURNS bigint
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
 select case when s.status='active' then
  case when s.entry_status='pending' then s.entry_cents else 0 end
  +coalesce((select sum(i.amount_cents+private.late_charges_cents(s.id, i.amount_cents,i.due_on,(now() at time zone 'America/Sao_Paulo')::date)) from public.installments i where i.sale_id=s.id and i.status not in('paid','cancelled') and i.agreement_id is null),0)
  +coalesce((select sum(i.amount_cents+private.late_charges_cents(s.id, i.amount_cents,i.due_on,(now() at time zone 'America/Sao_Paulo')::date)) from public.agreement_installments i join public.agreements a on a.id=i.agreement_id where a.sale_id=s.id and a.status='active' and i.status='open'),0)
 else 0 end::bigint from public.sales s where s.id=p_sale_id;
$$;
