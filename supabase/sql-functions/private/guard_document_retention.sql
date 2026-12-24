CREATE OR REPLACE FUNCTION private.guard_document_retention() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row jsonb; v_cpf text; v_cpfs text[]:='{}';
begin
  if tg_op<>'INSERT' then v_cpfs:=array_append(v_cpfs,private.retention_row_cpf(tg_table_name,to_jsonb(old))); end if;
  if tg_op<>'DELETE' then v_cpfs:=array_append(v_cpfs,private.retention_row_cpf(tg_table_name,to_jsonb(new))); end if;
  v_row:=case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
  for v_cpf in select distinct x from unnest(v_cpfs) x where x is not null order by x loop
    if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended(v_cpf,127)) then
      raise exception 'retention concurrent change; retry transaction' using errcode='40001'; end if;
    if exists(select 1 from public.document_retention_jobs j where j.cpf=v_cpf and j.status='removing') then
      if tg_op='UPDATE' and tg_table_name in('application_documents','customer_request_attachments')
        and (select auth.role())='service_role' and v_row->>'storage_removed_at' is not null
        and (v_row-'storage_removed_at'-'active')=(to_jsonb(old)-'storage_removed_at'-'active')
        and exists(select 1 from public.document_retention_jobs j where j.target_id=(v_row->>'id')::uuid and j.status='removing') then return new; end if;
      raise exception 'document retention in progress; retry after storage confirmation' using errcode='55000';
    end if;
  end loop;
  if tg_op='UPDATE' and tg_table_name='customer_requests' then new.retention_last_activity_at:=now(); end if;
  if tg_table_name='sales' and tg_op='UPDATE' then
    if new.status is distinct from old.status then new.retention_closed_at:=case when new.status in('paid','cancelled') then now() else null end; end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
