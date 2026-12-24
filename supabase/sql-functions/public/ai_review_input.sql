CREATE OR REPLACE FUNCTION public.ai_review_input(p_application_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_app public.applications;
  v_customer public.customers;
  v_history jsonb;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  select * into v_app from public.applications where id = p_application_id;
  if not found then return null; end if;
  select * into v_customer from public.customers where id = v_app.customer_id;
  select jsonb_build_object(
    'previous_sales', count(distinct s.id),
    'paid_installments', count(i.id) filter (where i.status = 'paid'),
    'paid_late_installments', count(i.id) filter (where i.status = 'paid' and (i.paid_at at time zone 'America/Sao_Paulo')::date > i.due_on),
    'overdue_installments', count(i.id) filter (where i.status not in ('paid', 'cancelled') and i.due_on < (now() at time zone 'America/Sao_Paulo')::date),
    'open_installments', count(i.id) filter (where i.status not in ('paid', 'cancelled')),
    'written_off_installments', count(i.id) filter (where i.written_off_at is not null),
    'agreement_installments', count(i.id) filter (where i.agreement_id is not null)
  ) into v_history
  from public.sales s
  join public.applications a on a.id = s.application_id
  join public.customers c on c.id = a.customer_id
  left join public.installments i on i.sale_id = s.id
  where c.cpf = v_customer.cpf and a.id <> v_app.id;
  return jsonb_build_object(
    'status', v_app.status,
    'proposal', jsonb_build_object(
      'sale_cents', v_app.proposed_sale_amount_cents, 'entry_cents', v_app.proposed_entry_cents,
      'installment_count', v_app.proposed_installment_count, 'installment_cents', v_app.proposed_installment_cents,
      'frequency', v_app.proposed_payment_frequency, 'first_due_on', v_app.proposed_first_due_on,
      'product', v_app.sale_description, 'store_notes', v_app.store_notes),
    'customer', jsonb_build_object(
      'age', case when v_customer.birth_date is null then null else extract(year from age(v_customer.birth_date))::int end,
      'occupation', v_customer.occupation, 'monthly_income_cents', v_customer.monthly_income_cents,
      'city', v_customer.city, 'state', v_customer.state),
    'documents', (select coalesce(jsonb_agg(d.document_type order by d.document_type), '[]'::jsonb)
      from public.application_documents d where d.application_id = v_app.id and d.active),
    'document_issues', (select coalesce(jsonb_agg(r.issue), '[]'::jsonb) from public.document_reviews r where r.application_id = v_app.id),
    'commitment', public.application_income_commitment(p_application_id),
    'signals', public.application_attention_signals(p_application_id),
    'history', coalesce(v_history, '{}'::jsonb)
  );
end;
$$;
