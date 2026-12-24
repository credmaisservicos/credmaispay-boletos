CREATE OR REPLACE FUNCTION private.accept_operational_delivery(p_delivery public.operational_deliveries) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if p_delivery.kind = 'promise' then
    update public.collection_contacts set promise_reminded_at = now() where id = p_delivery.reference_id and promise_reminded_at is null;
  elsif p_delivery.kind = 'contract' then
    insert into public.contract_reminders(id,sale_id) values(p_delivery.id,p_delivery.reference_id) on conflict(id) do nothing;
  elsif p_delivery.kind = 'monthly' then
    insert into public.monthly_reports_sent(scope,month) values(p_delivery.scope,p_delivery.report_month) on conflict do nothing;
  end if;
end;
$$;
