CREATE OR REPLACE FUNCTION public.anonymize_customer(p_cpf text, p_request_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_result text;
begin
  v_result:=private.anonymize_customer(p_cpf,p_request_id);
  if v_result='ok' then
    update public.customer_request_events e set body=case when e.body is null then null else '[anonimizado]' end
    where e.request_id in(select id from public.customer_requests where cpf=p_cpf);
    delete from public.customer_activity_preferences where cpf=p_cpf;
  end if;
  return v_result;
end $$;
