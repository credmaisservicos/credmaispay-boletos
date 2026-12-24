CREATE OR REPLACE FUNCTION public.finish_document_retention(p_id uuid, p_error text DEFAULT NULL::text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare j public.document_retention_jobs;
begin
  if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select * into j from public.document_retention_jobs where id=p_id for update;
  if not found or j.status<>'removing' then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(j.cpf,127));
  if exists(select 1 from storage.objects o where o.bucket_id=j.bucket and o.name=j.object_path) then
    update public.document_retention_jobs set last_error=left(coalesce(p_error,'storage_absence_not_proven'),200),retry_at=now()+interval '10 minutes' where id=p_id;
    return false;
  end if;
  if j.kind='document' then update public.application_documents set storage_removed_at=now(),active=false where id=j.target_id and object_path=j.object_path;
  else update public.customer_request_attachments set storage_removed_at=now() where id=j.target_id and object_path=j.object_path; end if;
  if not found then raise exception 'retention metadata changed' using errcode='22023'; end if;
  update public.document_retention_jobs set status='done',finished_at=now(),last_error=null where id=p_id;
  insert into public.audit_events(store_id,application_id,event_type,details) values(j.store_id,j.application_id,'retention.storage_removed',jsonb_build_object('job_id',j.id,'kind',j.kind,'target_id',j.target_id,'approved_by',j.approved_by,'reason',j.reason,'storage_absence_verified',true));
  return true;
end $$;
