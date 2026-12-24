CREATE OR REPLACE FUNCTION private.retention_storage_cpf(p_bucket text, p_name text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text;
begin
  if p_bucket='customer-attachments' then
    select cpf into v_cpf from public.customer_request_attachments where object_path=p_name;
    if v_cpf is null and p_name ~ '^requests/[0-9a-f-]{36}/' then select cpf into v_cpf from public.customer_requests where id=split_part(p_name,'/',2)::uuid; end if;
    if v_cpf is null and p_name ~ '^[0-9]{11}/' then v_cpf:=split_part(p_name,'/',1); end if;
  elsif p_bucket='application-documents' and p_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/' then
    select c.cpf into v_cpf from public.applications a join public.customers c on c.id=a.customer_id where a.id=split_part(p_name,'/',2)::uuid;
  end if;
  return v_cpf;
end $$;
