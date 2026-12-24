CREATE OR REPLACE FUNCTION private.lock_agreement_cancellation(p_agreement_id uuid) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare v_sale_id uuid;
begin
  select s.id into v_sale_id from public.sales s join public.agreements a on a.sale_id=s.id
  where a.id=p_agreement_id and s.status='active' and a.status='active'
    and (s.cancellation_pending_at is null or s.cancellation_pending_at<=now()-interval '10 minutes')
  for update of s;
  if not found or exists(select 1 from public.agreement_installments where agreement_id=p_agreement_id and status='paid')
    or private.customer_payment_proof_pending(v_sale_id)
    or exists(select 1 from public.sale_payment_creations where sale_id=v_sale_id and expires_at>now()) then
    raise exception 'agreement unavailable for cancellation' using errcode='22023';
  end if;
end;
$$;
