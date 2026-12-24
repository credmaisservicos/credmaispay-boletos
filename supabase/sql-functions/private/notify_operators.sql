CREATE OR REPLACE FUNCTION private.notify_operators(p_store_id uuid, p_event text, p_href text, p_application_id uuid, p_details jsonb) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
  insert into public.user_notifications(user_id,store_id,application_id,event_type,href,details)
  select m.user_id,p_store_id,p_application_id,p_event,p_href,coalesce(p_details,'{}'::jsonb)
  from public.user_memberships m where m.role='operator' and m.active and (
    m.operator_role in ('admin','finance') or not exists(
      select 1 from public.support_tickets t where p_event='support.message' and p_href ~ '^/operador/suporte/[0-9a-f-]{36}$'
        and t.id::text=right(p_href,36) and t.store_id=p_store_id and t.payout_dispute_expected_cents is not null
    )
  );
$_$;
