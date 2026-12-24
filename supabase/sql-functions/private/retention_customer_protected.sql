CREATE OR REPLACE FUNCTION private.retention_customer_protected(p_cpf text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists(select 1 from public.customer_requests where cpf=p_cpf and status not in('closed','cancelled'))
    or exists(select 1 from public.lgpd_requests where cpf=p_cpf and status='open')
    or exists(select 1 from public.document_reviews r join public.application_documents d on d.id=r.document_id
      join public.applications a on a.id=d.application_id join public.customers c on c.id=a.customer_id where c.cpf=p_cpf and d.active)
    or exists(select 1 from public.applications a join public.customers c on c.id=a.customer_id where c.cpf=p_cpf
      and (a.status in('draft','submitted','in_review','needs_information') or (a.status='approved' and
        coalesce((select d.valid_until from public.application_decisions d where d.application_id=a.id and d.action='approved' order by d.created_at desc limit 1),current_date)>=current_date)))
    or exists(select 1 from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id
      where c.cpf=p_cpf and (s.status='active' or s.entry_status='pending'
        or exists(select 1 from public.installments i where i.sale_id=s.id and i.status not in('paid','cancelled'))
        or exists(select 1 from public.agreements g where g.sale_id=s.id and g.status='active')
        or exists(select 1 from public.sale_contracts k where k.sale_id=s.id and k.status='pending')
        or exists(select 1 from public.store_payouts p where p.sale_id=s.id and p.status not in('completed','cancelled'))
        or exists(select 1 from public.sale_cancellation_requests r where r.sale_id=s.id and r.status='pending')))
    or exists(select 1 from public.provider_webhook_events e join public.bank_charge_history h on h.charge_id=e.charge_id
      left join public.installments i on h.target_kind='installment' and i.id=h.target_id
      left join public.agreement_installments ai on h.target_kind='agreement_installment' and ai.id=h.target_id
      left join public.agreements g on g.id=ai.agreement_id
      left join public.sale_payoffs p on h.target_kind='payoff' and p.id=h.target_id
      left join public.installment_bundles b on h.target_kind='bundle' and b.id=h.target_id
      join public.sales s on s.id=coalesce(i.sale_id,g.sale_id,p.sale_id,b.sale_id,case when h.target_kind='entry' then h.target_id end)
      join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id
      where c.cpf=p_cpf and e.outcome not in('installment_paid','entry_paid','agreement_installment_paid','payoff_paid','bundle_paid','duplicate')
        and not exists(select 1 from public.reconciliation_reviews r where r.kind='payment' and r.ref=e.id::text and r.reopened_at is null))
$$;
