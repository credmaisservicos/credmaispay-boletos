CREATE OR REPLACE FUNCTION public.claim_operator_alerts(p_limit integer DEFAULT 10) RETURNS TABLE(alert_id uuid, application_id uuid, protocol text, store_name text, customer_first_name text, sale_amount_cents bigint, installment_count integer, customer_waiting boolean, resubmitted boolean)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.operator_whatsapp_alerts set status = 'failed', last_error_code = 'delivery_result_unknown'
  where status = 'sending' and claimed_at < now() - interval '15 minutes';
  return query
  with claimed as (
    update public.operator_whatsapp_alerts o
    set status = 'sending', attempts = o.attempts + 1, claimed_at = now()
    where o.id in (
      select x.id from public.operator_whatsapp_alerts x where x.status = 'pending'
      order by x.created_at limit least(greatest(coalesce(p_limit, 10), 1), 50) for update skip locked
    )
    returning o.id, o.application_id, o.store_id
  )
  select c.id, c.application_id, a.protocol, st.name, split_part(cu.full_name, ' ', 1),
    a.proposed_sale_amount_cents, a.proposed_installment_count, a.customer_waiting,
    exists (select 1 from public.application_decisions d where d.application_id = a.id and d.action = 'needs_information')
  from claimed c
  join public.applications a on a.id = c.application_id
  join public.stores st on st.id = c.store_id
  join public.customers cu on cu.id = a.customer_id;
end;
$$;
