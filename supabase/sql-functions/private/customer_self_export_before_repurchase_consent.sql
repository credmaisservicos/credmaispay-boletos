CREATE OR REPLACE FUNCTION private.customer_self_export_before_repurchase_consent(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_original jsonb; v_cpf text:=private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  v_original:=private.customer_self_export(p_token);
  return v_original||jsonb_build_object(
    'request_history',coalesce((select jsonb_agg(to_jsonb(t)) from(select e.id,e.request_id,e.actor_kind,e.event_type,e.body,e.created_at from public.customer_request_events e join public.customer_requests r on r.id=e.request_id where r.cpf=v_cpf order by e.created_at)t),'[]'::jsonb),
    'attachment_versions',coalesce((select jsonb_agg(to_jsonb(t)) from(select id,request_id,mime_type,file_size_bytes,created_at,superseded_by from public.customer_request_attachments where cpf=v_cpf)t),'[]'::jsonb),
    'activity_preferences',coalesce((select jsonb_agg(to_jsonb(t)-'cpf') from public.customer_activity_preferences t where cpf=v_cpf),'[]'::jsonb),
    'purchase_interests',coalesce((select jsonb_agg(to_jsonb(t)-'cpf') from public.customer_purchase_interests t where cpf=v_cpf),'[]'::jsonb),
    'quotations',coalesce((select jsonb_agg(to_jsonb(t)) from(select q.id,q.store_id,q.description,q.amount_cents,q.entry_cents,q.installment_count,q.payment_frequency,q.valid_until,q.stage,q.created_at from public.store_quotations q join public.customers c on c.id=q.customer_id where c.cpf=v_cpf)t),'[]'::jsonb),
    'aftersale_events',coalesce((select jsonb_agg(to_jsonb(t)) from(select e.id,e.sale_id,e.kind,e.scheduled_on,e.notes,e.created_at from public.store_aftersale_events e join public.sales s on s.id=e.sale_id join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id where c.cpf=v_cpf)t),'[]'::jsonb)
  );
end; $$;
