CREATE OR REPLACE FUNCTION public.document_retention_preview() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not(select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  return jsonb_build_object('policy',(select to_jsonb(p) from public.document_retention_policy p where singleton),
    'eligible_count',(select count(*) from private.document_retention_candidates() c where not exists(select 1 from public.document_retention_jobs j where j.bucket=c.bucket and j.object_path=c.object_path and j.status in('queued','removing','done'))),
    'items',coalesce((select jsonb_agg(to_jsonb(t)-'cpf'-'object_path') from(select c.* from private.document_retention_candidates() c where not exists(select 1 from public.document_retention_jobs j where j.bucket=c.bucket and j.object_path=c.object_path and j.status in('queued','removing','done')) order by c.eligible_at,c.target_id limit 100)t),'[]'::jsonb),
    'jobs',coalesce((select jsonb_agg(to_jsonb(t)) from(select id,kind,status,attempts,last_error,created_at,finished_at,reason from public.document_retention_jobs order by created_at desc,id limit 100)t),'[]'::jsonb));
end $$;
