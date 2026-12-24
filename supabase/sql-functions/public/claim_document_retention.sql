CREATE OR REPLACE FUNCTION public.claim_document_retention(p_limit integer DEFAULT 5) RETURNS TABLE(id uuid, bucket text, object_path text, object_present boolean)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare j public.document_retention_jobs;
begin
  if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  perform 1 from public.document_retention_policy where singleton for share;
  perform 1 from public.platform_settings where singleton for share;
  for j in select x.* from public.document_retention_jobs x where x.status in('queued','removing') and x.retry_at<=now()
    order by x.retry_at,x.id for update skip locked limit least(greatest(coalesce(p_limit,5),1),10) loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(j.cpf,127));
    if j.status='queued' and (j.policy_version<>(select version from public.document_retention_policy where singleton)
      or not exists(select 1 from public.user_memberships m where m.user_id=j.approved_by and m.role='operator' and m.operator_role='admin' and m.active)
      or not exists(select 1 from private.document_retention_candidates() c where c.kind=j.kind and c.target_id=j.target_id and c.object_path=j.object_path)) then
      update public.document_retention_jobs set status='skipped',last_error='case_or_policy_changed',finished_at=now() where document_retention_jobs.id=j.id;
      insert into public.audit_events(store_id,application_id,event_type,details) values(j.store_id,j.application_id,'retention.skipped',jsonb_build_object('job_id',j.id,'reason','case_or_policy_changed'));
      continue;
    end if;
    update public.document_retention_jobs set status='removing',attempts=attempts+1,retry_at=now()+interval '3 minutes' where document_retention_jobs.id=j.id;
    return query select j.id,j.bucket,j.object_path,exists(select 1 from storage.objects o where o.bucket_id=j.bucket and o.name=j.object_path);
  end loop;
end $$;
