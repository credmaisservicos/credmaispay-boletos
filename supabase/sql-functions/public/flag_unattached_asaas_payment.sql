CREATE OR REPLACE FUNCTION public.flag_unattached_asaas_payment(p_operation uuid, p_remote_id text, p_amount_cents bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v public.asaas_operations;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v from public.asaas_operations where id = p_operation and kind = 'charge';
  if not found or v.remote_id is distinct from p_remote_id then raise exception 'operation not found' using errcode = '22023'; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v.store_id, null, 'payment.needs_review', jsonb_build_object(
    'charge_id', 'asaas:' || v.environment || ':' || v.remote_id, 'outcome', 'asaas:unattached',
    'received_cents', p_amount_cents, 'target_reference', v.target_reference));
end; $$;
