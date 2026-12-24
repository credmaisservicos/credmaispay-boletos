CREATE OR REPLACE FUNCTION public.case_followup_renegotiation(p_request_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
 if not (select private.is_operator()) then raise exception 'operator required' using errcode='42501';end if;
 return (select jsonb_build_object('request_id',q.request_id,'sale_id',q.sale_id,'application_id',s.application_id,'sale_status',s.status,
 'customer_name',r.customer_name,'request_status',r.status,'created_at',q.created_at,'total_cents',q.total_cents,'entry_cents',q.entry_cents,'installments',q.installment_cents,
 'current_balance_cents',private.case_followup_balance(q.sale_id),'decision',
 (select jsonb_build_object('id',d.id,'outcome',d.outcome,'reason',d.reason,'public_message',d.public_message,'balance_cents',d.balance_cents,'created_at',d.created_at) from public.case_followup_decisions d where d.request_id=q.request_id))
 from public.customer_renegotiation_requests q join public.customer_requests r on r.id=q.request_id join public.sales s on s.id=q.sale_id where q.request_id=p_request_id);
end $$;
