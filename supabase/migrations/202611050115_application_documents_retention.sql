-- Retention of credit documents: 90 days after the last change of a refused or cancelled application, its document rows are deleted
-- (reviews and AI pre-checks cascade). The files leave Storage through the existing orphan sweep, which removes any object
-- without a row in application_documents, so a failed removal is retried by the cron without keeping the data referenced.
-- Approved applications and active sales keep their documents.

create or replace function public.purge_expired_application_documents(p_limit integer default 200)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer := 0;
  r record;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  for r in
    select a.id as application_id, a.store_id, count(*) as docs
    from public.applications a
    join public.application_documents d on d.application_id = a.id
    where a.status in ('rejected', 'cancelled') and a.updated_at < now() - interval '90 days'
    group by a.id, a.store_id
    order by min(a.updated_at)
    limit least(greatest(coalesce(p_limit, 200), 1), 500)
  loop
    delete from public.application_documents where application_id = r.application_id;
    insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (r.store_id, r.application_id, null, 'documents.retention_purged', jsonb_build_object('documents', r.docs, 'retention_days', 90));
    v_deleted := v_deleted + r.docs;
  end loop;
  return v_deleted;
end;
$$;

revoke all on function public.purge_expired_application_documents(integer) from public, anon, authenticated;
grant execute on function public.purge_expired_application_documents(integer) to service_role;
