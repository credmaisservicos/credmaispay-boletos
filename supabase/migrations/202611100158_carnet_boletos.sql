-- Full carnet by boleto. Once a sale is concluded (contract accepted, entry paid or not required) every open
-- installment gets its Asaas boleto, so the customer sees all of them in the app and the store prints the carnet.
-- Sales paid by Pix Automático are left out: the bank debits those installments. Boletos of installments that
-- end paid by other means, renegotiated or cancelled are cancelled at Asaas, so they cannot be paid twice.

-- Installments waiting for their boleto, oldest due date first. An installment whose last attempt failed waits
-- 6 hours, so one rejected charge does not hold the queue.
create function public.carnet_installments_to_issue(p_today date, p_limit integer default 24)
returns table (installment_id uuid) language sql stable security definer set search_path = '' as $$
  select i.id from public.installments i
  join public.sales s on s.id = i.sale_id
  join public.sale_contracts c on c.sale_id = s.id and c.status = 'accepted'
  where s.status = 'active' and s.entry_status in ('paid', 'not_required')
    and i.status not in ('paid', 'cancelled') and i.agreement_id is null
    and i.boleto_url is null and i.provider_charge_id is null and i.due_on >= p_today
    and not exists (select 1 from public.pix_automatic_authorizations a where a.sale_id = s.id
      and (a.status = 'active' or (a.status = 'created' and a.expires_at > now())))
    and not exists (select 1 from public.asaas_operations o where o.kind = 'charge' and o.target_reference = 'installment:' || i.id::text
      and o.state in ('creating', 'uncertain', 'rejected') and o.updated_at > now() - interval '6 hours')
  order by i.due_on, i.installment_number
  limit least(greatest(coalesce(p_limit, 24), 1), 100);
$$;
revoke all on function public.carnet_installments_to_issue(date, integer) from public, anon, authenticated;
grant execute on function public.carnet_installments_to_issue(date, integer) to service_role;

-- Live installment boletos whose installment is already paid or cancelled and that were not checked yet
-- (result.carnet_check is written after the check, paid or cancelled at Asaas).
create function public.stale_installment_boletos(p_environment text, p_limit integer default 20)
returns table (operation_id uuid, remote_id text, result jsonb) language sql stable security definer set search_path = '' as $$
  select o.id, o.remote_id, o.result from public.asaas_operations o
  join public.installments i on o.target_reference = 'installment:' || i.id::text
  where o.environment = p_environment and o.kind = 'charge' and o.billing_type = 'BOLETO' and o.state = 'created' and o.remote_id is not null
    and i.status in ('paid', 'cancelled') and coalesce(o.result ->> 'carnet_check', '') = ''
  order by o.updated_at
  limit least(greatest(coalesce(p_limit, 20), 1), 100);
$$;
revoke all on function public.stale_installment_boletos(text, integer) from public, anon, authenticated;
grant execute on function public.stale_installment_boletos(text, integer) to service_role;
