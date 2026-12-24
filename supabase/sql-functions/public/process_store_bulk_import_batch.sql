CREATE OR REPLACE FUNCTION public.process_store_bulk_import_batch() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_job public.import_jobs; v_child public.import_jobs;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select j.* into v_job from public.import_jobs j
    where j.status='running' and j.queued_at is not null
    order by j.queued_at,j.id limit 1 for update skip locked;
  if not found then return '{"status":"idle"}'; end if;
  select j.* into strict v_child from public.import_jobs j where j.parent_job_id=v_job.id and j.status='staged'
    order by j.batch_offset limit 1;

  v_job:=private.apply_confirmed_bulk_import_batch(v_job,v_child.id);
  if v_job.status in ('completed','failed') then
    insert into public.user_notifications(user_id,store_id,event_type,href,details)
    values(v_job.created_by,v_job.store_id,'import.completed','/loja/importacoes/'||v_job.id,
      jsonb_build_object('status',v_job.status,'kind',v_job.kind,'created',v_job.created_rows,
        'updated',v_job.updated_rows,'skipped',v_job.skipped_rows,'rejected',v_job.rejected_rows));
  end if;
  return jsonb_build_object('status',v_job.status,'job_id',v_job.id,
    'processed_rows',case when v_job.status='failed' then 0 else v_child.total_rows end);
end;
$$;
