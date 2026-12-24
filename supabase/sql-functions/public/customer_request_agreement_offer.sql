CREATE OR REPLACE FUNCTION public.customer_request_agreement_offer(p_token text, p_sale_id uuid, p_count integer) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_cpf text := private.customer_session_cpf(p_token);
  v_name text;
  v_quote jsonb;
  v_total bigint;
  v_id uuid;
begin
  if v_cpf is null then return 'invalid_session'; end if;
  select c.full_name into v_name
  from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
  where s.id = p_sale_id and c.cpf = v_cpf;
  if not found then return 'not_found'; end if;
  perform 1 from public.sales where id = p_sale_id for update;
  if exists (select 1 from public.agreement_proposals where sale_id = p_sale_id and origin = 'customer' and status = 'accepted') then return 'already_requested'; end if;
  if exists (select 1 from public.agreement_proposals where sale_id = p_sale_id and status = 'pending' and expires_at > now()) then return 'proposal_pending'; end if;
  v_quote := private.agreement_offer_quote(p_sale_id);
  if v_quote is null then return 'not_available'; end if;
  if p_count is null or not exists (select 1 from jsonb_array_elements(v_quote->'options') o where (o->>'count')::integer = p_count) then return 'invalid_option'; end if;
  v_total := (v_quote->>'total_cents')::bigint;
  insert into public.agreement_proposals (sale_id, store_id, installment_ids, discount_bps, entry_cents, installment_count, first_due_on,
    total_cents, part_cents, note, created_by, origin, status, answered_at)
  values (p_sale_id, (v_quote->>'store_id')::uuid, array(select jsonb_array_elements_text(v_quote->'installment_ids')::uuid),
    (v_quote->>'discount_bps')::integer, 0, p_count, (v_quote->>'first_due_on')::date, v_total, ceil(v_total::numeric / p_count)::bigint,
    'Pedido pelo cliente no app (oferta pronta)', null, 'customer', 'accepted', now())
  returning id into v_id;
  perform private.notify_operators((v_quote->>'store_id')::uuid, 'agreement.offer_requested', '/operador/cobranca-hoje',
    (v_quote->>'application_id')::uuid, jsonb_build_object('name', v_name, 'count', p_count, 'total_cents', v_total));
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values ((v_quote->>'store_id')::uuid, (v_quote->>'application_id')::uuid, null, 'agreement.offer_requested',
    jsonb_build_object('proposal_id', v_id, 'count', p_count, 'total_cents', v_total, 'discount_bps', (v_quote->>'discount_bps')::integer));
  return 'requested';
end;
$$;
