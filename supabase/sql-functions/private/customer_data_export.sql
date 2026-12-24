CREATE OR REPLACE FUNCTION private.customer_data_export(p_cpf text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if v_cpf !~ '^[0-9]{11}$' then raise exception 'invalid cpf' using errcode = '22023'; end if;
  insert into public.audit_events (actor_id, event_type, details) values ((select auth.uid()), 'lgpd.export', jsonb_build_object('cpf_end', right(v_cpf, 4)));
  return jsonb_build_object(
    'generated_at', now(), 'cpf', v_cpf,
    'customers', coalesce((select jsonb_agg(to_jsonb(c) - 'created_by') from public.customers c where c.cpf = v_cpf), '[]'::jsonb),
    'applications', coalesce((select jsonb_agg(jsonb_build_object('protocol', a.protocol, 'store', s.name, 'status', a.status, 'created_at', a.created_at, 'submitted_at', a.submitted_at,
        'proposed_sale_amount_cents', a.proposed_sale_amount_cents, 'sale_description', a.sale_description, 'consent_at', a.consent_at))
      from public.applications a join public.customers c on c.id = a.customer_id join public.stores s on s.id = a.store_id where c.cpf = v_cpf), '[]'::jsonb),
    'decisions', coalesce((select jsonb_agg(jsonb_build_object('protocol', a.protocol, 'action', d.action, 'reason', d.reason, 'created_at', d.created_at))
      from public.application_decisions d join public.applications a on a.id = d.application_id join public.customers c on c.id = a.customer_id where c.cpf = v_cpf), '[]'::jsonb),
    'documents', coalesce((select jsonb_agg(jsonb_build_object('protocol', a.protocol, 'type', doc.document_type, 'file_name', doc.file_name, 'created_at', doc.created_at, 'active', doc.active))
      from public.application_documents doc join public.applications a on a.id = doc.application_id join public.customers c on c.id = a.customer_id where c.cpf = v_cpf), '[]'::jsonb),
    'sales', coalesce((select jsonb_agg(jsonb_build_object('protocol', a.protocol, 'status', s.status, 'sale_amount_cents', s.sale_amount_cents, 'entry_cents', s.entry_cents,
        'installments', (select jsonb_agg(jsonb_build_object('number', i.installment_number, 'due_on', i.due_on, 'amount_cents', i.amount_cents, 'status', i.status, 'paid_at', i.paid_at) order by i.installment_number) from public.installments i where i.sale_id = s.id),
        'contract', (select jsonb_build_object('status', k.status, 'accepted_at', k.accepted_at, 'accepted_name', k.accepted_name, 'accepted_ip', k.accepted_ip, 'body', k.body) from public.sale_contracts k where k.sale_id = s.id)))
      from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where c.cpf = v_cpf), '[]'::jsonb),
    'collection_contacts', coalesce((select jsonb_agg(jsonb_build_object('channel', cc.channel, 'outcome', cc.outcome, 'promised_on', cc.promised_on, 'note', cc.note, 'created_at', cc.created_at))
      from public.collection_contacts cc join public.sales s on s.id = cc.sale_id join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where c.cpf = v_cpf), '[]'::jsonb),
    'customer_requests', coalesce((select jsonb_agg(jsonb_build_object('kind', r.kind, 'message', r.message, 'status', r.status, 'response', r.response, 'created_at', r.created_at)) from public.customer_requests r where r.cpf = v_cpf), '[]'::jsonb),
    'self_service_forms', coalesce((select jsonb_agg(to_jsonb(p) - 'handled_by' - 'upload_session_id') from public.pre_applications p where p.cpf = v_cpf), '[]'::jsonb),
    'restrictions', coalesce((select jsonb_agg(jsonb_build_object('reason', r.reason, 'created_at', r.created_at, 'removed_at', r.removed_at)) from public.cpf_restrictions r where r.cpf = v_cpf), '[]'::jsonb),
    'lgpd_requests', coalesce((select jsonb_agg(jsonb_build_object('kind', l.kind, 'status', l.status, 'created_at', l.created_at, 'resolved_at', l.resolved_at)) from public.lgpd_requests l where l.cpf = v_cpf), '[]'::jsonb)
  );
end; $_$;
