CREATE OR REPLACE FUNCTION private.retention_row_cpf(p_table text, v_row jsonb) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text; v_sale uuid; v_app uuid;
begin
  if p_table in('customers','customer_requests','customer_request_attachments','lgpd_requests') then v_cpf:=v_row->>'cpf';
  elsif p_table='bank_charge_history' then v_cpf:=private.retention_charge_cpf(v_row->>'target_kind',(v_row->>'target_id')::uuid);
  elsif p_table='provider_webhook_events' then
    select private.retention_charge_cpf(h.target_kind,h.target_id) into v_cpf from public.bank_charge_history h where h.charge_id=v_row->>'charge_id';
  elsif p_table='reconciliation_reviews' then
    if v_row->>'kind'='payment' then
      select private.retention_charge_cpf(h.target_kind,h.target_id) into v_cpf from public.provider_webhook_events e
        join public.bank_charge_history h on h.charge_id=e.charge_id where e.id::text=v_row->>'ref';
    end if;
  elsif p_table='applications' then select cpf into v_cpf from public.customers where id=(v_row->>'customer_id')::uuid;
  elsif p_table in('application_documents','application_decisions','document_reviews') then v_app:=(v_row->>'application_id')::uuid;
  elsif p_table='customer_request_events' then select cpf into v_cpf from public.customer_requests where id=(v_row->>'request_id')::uuid;
  else
    if p_table='sales' then v_app:=(v_row->>'application_id')::uuid;
    elsif p_table='agreement_installments' then select sale_id into v_sale from public.agreements where id=(v_row->>'agreement_id')::uuid;
    else v_sale:=(v_row->>'sale_id')::uuid; end if;
    if v_app is null then select application_id into v_app from public.sales where id=v_sale; end if;
  end if;
  if v_cpf is null then select c.cpf into v_cpf from public.applications a join public.customers c on c.id=a.customer_id where a.id=v_app; end if;
  return v_cpf;
end $$;
