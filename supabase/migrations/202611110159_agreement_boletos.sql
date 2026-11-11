-- Renegotiation by boleto, like the carnet (migration 158). Every open installment of an active agreement gets
-- its Asaas boleto; boletos of agreement installments paid by other means, or of an agreement no longer active,
-- are cancelled at Asaas so they cannot be paid twice.

create function public.agreement_installments_to_issue(p_today date, p_limit integer default 24)
returns table (agreement_installment_id uuid) language sql stable security definer set search_path = '' as $$
  select i.id from public.agreement_installments i
  join public.agreements a on a.id = i.agreement_id and a.status = 'active'
  join public.sales s on s.id = a.sale_id and s.status = 'active'
  where i.status = 'open' and i.boleto_url is null and i.pix_charge_id is null and i.due_on >= p_today
    and not exists (select 1 from public.asaas_operations o where o.kind = 'charge' and o.target_reference = 'agreement_installment:' || i.id::text
      and o.state in ('creating', 'uncertain', 'rejected') and o.updated_at > now() - interval '6 hours')
  order by i.due_on, i.number
  limit least(greatest(coalesce(p_limit, 24), 1), 100);
$$;
revoke all on function public.agreement_installments_to_issue(date, integer) from public, anon, authenticated;
grant execute on function public.agreement_installments_to_issue(date, integer) to service_role;

create function public.stale_agreement_boletos(p_environment text, p_limit integer default 20)
returns table (operation_id uuid, remote_id text, result jsonb) language sql stable security definer set search_path = '' as $$
  select o.id, o.remote_id, o.result from public.asaas_operations o
  join public.agreement_installments i on o.target_reference = 'agreement_installment:' || i.id::text
  join public.agreements a on a.id = i.agreement_id
  where o.environment = p_environment and o.kind = 'charge' and o.billing_type = 'BOLETO' and o.state = 'created' and o.remote_id is not null
    and (i.status in ('paid', 'cancelled') or a.status <> 'active') and coalesce(o.result ->> 'carnet_check', '') = ''
  order by o.updated_at
  limit least(greatest(coalesce(p_limit, 20), 1), 100);
$$;
revoke all on function public.stale_agreement_boletos(text, integer) from public, anon, authenticated;
grant execute on function public.stale_agreement_boletos(text, integer) to service_role;
