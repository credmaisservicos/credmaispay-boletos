CREATE OR REPLACE FUNCTION private.retention_last_activity(p_cpf text) RETURNS timestamp with time zone
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select greatest(
    (select max(c.updated_at) from public.customers c where c.cpf=p_cpf),
    (select max(a.updated_at) from public.applications a join public.customers c on c.id=a.customer_id where c.cpf=p_cpf),
    (select max(r.retention_last_activity_at) from public.customer_requests r where r.cpf=p_cpf),
    (select max(e.created_at) from public.customer_request_events e join public.customer_requests r on r.id=e.request_id where r.cpf=p_cpf),
    (select max(t.created_at) from public.customer_request_attachments t where t.cpf=p_cpf),
    (select max(d.created_at) from public.application_documents d join public.applications a on a.id=d.application_id join public.customers c on c.id=a.customer_id where c.cpf=p_cpf),
    (select max(o.updated_at) from storage.objects o join public.application_documents d on o.bucket_id='application-documents' and o.name=d.object_path join public.applications a on a.id=d.application_id join public.customers c on c.id=a.customer_id where c.cpf=p_cpf),
    (select max(o.updated_at) from storage.objects o join public.customer_request_attachments t on o.bucket_id='customer-attachments' and o.name=t.object_path where t.cpf=p_cpf),
    (select max(greatest(s.created_at,s.retention_closed_at,s.entry_paid_at)) from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id where c.cpf=p_cpf),
    (select max(i.paid_at) from public.installments i join public.sales s on s.id=i.sale_id join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id where c.cpf=p_cpf),
    (select max(i.paid_at) from public.agreement_installments i join public.agreements g on g.id=i.agreement_id join public.sales s on s.id=g.sale_id join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id where c.cpf=p_cpf),
    (select max(r.resolved_at) from public.lgpd_requests r where r.cpf=p_cpf))
$$;
