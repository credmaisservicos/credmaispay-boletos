CREATE OR REPLACE FUNCTION public.approve_document_retention_batch(p_keys text[], p_version integer, p_reason text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare c record; v_count integer:=0;
begin
  if not(select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  if coalesce(cardinality(p_keys),0) not between 1 and 25 or length(trim(coalesce(p_reason,''))) not between 3 and 300 then raise exception 'selection and reason required' using errcode='22023'; end if;
  perform 1 from public.document_retention_policy where singleton and version=p_version for update;
  if not found then raise exception 'policy changed' using errcode='22023'; end if;
  for c in select x.* from private.document_retention_candidates() x where x.kind||':'||x.target_id::text=any(p_keys) order by x.cpf,x.target_id loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(c.cpf,127));
    if private.retention_customer_protected(c.cpf) then raise exception 'case changed' using errcode='22023'; end if;
    insert into public.document_retention_jobs(kind,target_id,cpf,store_id,application_id,bucket,object_path,policy_version,eligible_at,approved_by,reason)
    values(c.kind,c.target_id,c.cpf,c.store_id,c.application_id,c.bucket,c.object_path,p_version,c.eligible_at,(select auth.uid()),trim(p_reason)) on conflict do nothing;
    if found then v_count:=v_count+1; end if;
  end loop;
  if v_count<>cardinality(p_keys) then raise exception 'selection changed' using errcode='22023'; end if;
  insert into public.audit_events(actor_id,event_type,details) values((select auth.uid()),'retention.batch_approved',jsonb_build_object('keys',p_keys,'count',v_count,'policy_version',p_version,'reason',trim(p_reason)));
  return v_count;
end $$;
