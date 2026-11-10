-- A received Asaas payment whose charge was never attached to its obligation (for example, the Pix was created
-- but the app failed before recording it) used to answer 503 forever and block the sequential webhook queue.
-- After a grace period the webhook records it for operator review instead; nothing is settled automatically.
create function public.flag_unattached_asaas_payment(p_operation uuid, p_remote_id text, p_amount_cents bigint)
returns void language plpgsql volatile security definer set search_path = '' as $$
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
revoke all on function public.flag_unattached_asaas_payment(uuid, text, bigint) from public, anon, authenticated;
grant execute on function public.flag_unattached_asaas_payment(uuid, text, bigint) to service_role;
