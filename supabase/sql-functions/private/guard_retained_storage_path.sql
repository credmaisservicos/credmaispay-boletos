CREATE OR REPLACE FUNCTION private.guard_retained_storage_path() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text; v_cpfs text[];
begin
  v_cpfs:=array[private.retention_storage_cpf(new.bucket_id,new.name)];
  if tg_op='UPDATE' then v_cpfs:=array_append(v_cpfs,private.retention_storage_cpf(old.bucket_id,old.name)); end if;
  for v_cpf in select distinct x from unnest(v_cpfs) x where x is not null order by x loop
    if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended(v_cpf,127)) then
      raise exception 'retention concurrent upload; retry transaction' using errcode='40001'; end if;
    if exists(select 1 from public.document_retention_jobs where cpf=v_cpf and status='removing') then
      raise exception 'document retention in progress; retry after storage confirmation' using errcode='55000'; end if;
  end loop;
  if tg_op='UPDATE' then
    if exists(select 1 from public.document_retention_jobs j where j.bucket=old.bucket_id and j.object_path=old.name and j.status in('removing','done')) then
      raise exception 'retired storage path cannot change' using errcode='55000'; end if;
  end if;
  if exists(select 1 from public.document_retention_jobs j where j.bucket=new.bucket_id and j.object_path=new.name and j.status in('removing','done')) then
    raise exception 'retired storage path cannot be reused' using errcode='55000'; end if;
  return new;
end $$;
