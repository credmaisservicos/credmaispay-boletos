CREATE OR REPLACE FUNCTION public.operator_field_summary() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_month timestamptz := date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', a.user_id, 'name', a.full_name, 'kind', a.kind, 'coordinator_id', a.coordinator_id, 'phone', a.phone, 'active', a.active,
      'rate_bps', a.commission_rate_bps, 'override_bps', a.override_rate_bps, 'seller_rate_bps', a.seller_rate_bps,
      'forms_month', (select count(*) from public.pre_applications p where p.field_agent_id = a.user_id and p.created_at >= v_month),
      'sales_month', (select count(*) from public.sales s join public.applications ap on ap.id = s.application_id where ap.field_agent_id = a.user_id and s.created_at >= v_month and s.status <> 'cancelled'),
      'sales_month_cents', (select coalesce(sum(s.sale_amount_cents), 0) from public.sales s join public.applications ap on ap.id = s.application_id where ap.field_agent_id = a.user_id and s.created_at >= v_month and s.status <> 'cancelled'),
      'pending_cents', (select coalesce(sum(amount_cents), 0) from public.field_commissions c where c.agent_id = a.user_id and c.status = 'pending'),
      'payable_cents', pc.payable_cents, 'next_payable_at', pc.next_payable_at,
      'late_customers', (select count(distinct ap.customer_id) from public.installments i join public.sales s on s.id = i.sale_id and s.status = 'active'
        join public.applications ap on ap.id = s.application_id where ap.field_agent_id = a.user_id and i.status in ('issued', 'sent', 'overdue') and i.due_on < v_today)
    ) order by coalesce(a.coordinator_id, a.user_id), a.kind, a.full_name) from public.field_agents a
    cross join lateral (
      select coalesce(sum(c.amount_cents) filter (where d.payable_at<=now()),0) payable_cents,
        min(d.payable_at) filter (where d.payable_at>now()) next_payable_at
      from public.field_commissions c
      cross join lateral (select private.field_commission_payable_at(c.sale_id) payable_at offset 0) d
      where c.agent_id=a.user_id and c.status='pending'
    ) pc), '[]'::jsonb);
end; $$;
