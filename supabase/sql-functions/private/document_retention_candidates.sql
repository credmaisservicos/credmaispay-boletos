CREATE OR REPLACE FUNCTION private.document_retention_candidates() RETURNS TABLE(kind text, target_id uuid, cpf text, store_id uuid, application_id uuid, bucket text, object_path text, label text, eligible_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with policy as(select p.*,s.lgpd_retention_years from public.document_retention_policy p cross join public.platform_settings s where p.singleton and s.singleton),
  candidates as(
    select 'attachment'::text kind,t.id target_id,t.cpf,r.store_id,null::uuid application_id,'customer-attachments'::text bucket,t.object_path,
      'Anexo do atendimento '||left(r.id::text,8) label,
      greatest(r.retention_last_activity_at,t.created_at,private.retention_last_activity(t.cpf))+make_interval(days=>p.attachment_days) eligible_at
    from public.customer_request_attachments t join public.customer_requests r on r.id=t.request_id cross join policy p
    where t.storage_removed_at is null and r.status in('closed','cancelled') and p.attachment_days is not null
    union all
    select 'document',d.id,c.cpf,d.store_id,a.id,'application-documents',d.object_path,a.protocol||' · '||d.file_name,
      greatest(private.retention_last_activity(c.cpf),a.updated_at,d.created_at,
        (select max(x.created_at) from public.application_decisions x where x.application_id=a.id),
        case when a.status in('approved','expired') then (select (x.valid_until + 1)::timestamp at time zone 'America/Sao_Paulo' from public.application_decisions x where x.application_id=a.id and x.action='approved' order by x.created_at desc,x.id desc limit 1) end)
      + greatest(make_interval(days=>case when s.id is not null then p.document_days when a.status in('approved','expired') then p.expired_approval_days else p.rejected_days end),
        case when s.id is not null then make_interval(years=>p.lgpd_retention_years) else interval '0 days' end)
    from public.application_documents d join public.applications a on a.id=d.application_id join public.customers c on c.id=a.customer_id
      left join public.sales s on s.application_id=a.id cross join policy p
    where d.storage_removed_at is null and (
      (s.id is not null and s.status in('paid','cancelled') and s.retention_closed_at is not null and p.document_days is not null)
      or (s.id is null and a.status in('rejected','cancelled') and p.rejected_days is not null)
      or (s.id is null and a.status in('approved','expired') and p.expired_approval_days is not null and
        (select x.valid_until from public.application_decisions x where x.application_id=a.id and x.action='approved'
          order by x.created_at desc,x.id desc limit 1)<(now() at time zone 'America/Sao_Paulo')::date)))
  select x.* from candidates x where x.eligible_at<=now() and not private.retention_customer_protected(x.cpf)
$$;
