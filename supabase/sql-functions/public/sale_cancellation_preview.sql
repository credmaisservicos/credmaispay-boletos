CREATE OR REPLACE FUNCTION public.sale_cancellation_preview(p_sale_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
    'status', s.status,
    'open_installments', (select count(*) from public.installments i where i.sale_id = s.id and i.status not in ('paid', 'cancelled')),
    'open_cents', (select coalesce(sum(i.amount_cents), 0) from public.installments i where i.sale_id = s.id and i.status not in ('paid', 'cancelled')),
    'paid_installments', (select count(*) from public.installments i where i.sale_id = s.id and i.status = 'paid'),
    'scheduled_reminders', (select count(*) from public.notification_jobs j join public.installments i on i.id = j.installment_id
      where i.sale_id = s.id and j.status = 'scheduled' and i.status not in ('paid', 'cancelled')),
    'pending_payouts', (select count(*) from public.store_payouts p where p.sale_id = s.id and p.status in ('awaiting_approval', 'pending', 'processing', 'failed')),
    'pending_payouts_cents', (select coalesce(sum(p.amount_cents), 0) from public.store_payouts p where p.sale_id = s.id and p.status in ('awaiting_approval', 'pending', 'processing', 'failed')),
    'entry_status', s.entry_status,
    'entry_cents', s.entry_cents)
    - case when (select private.is_operator()) or (select private.store_can('repasses_ler'))
      then array[]::text[] else array['pending_payouts', 'pending_payouts_cents'] end
  from public.sales s
  where s.id = p_sale_id
    and ((select private.is_operator()) or (s.store_id = (select private.current_store_id())
      and (select private.store_can('propostas_ler')) and (select private.store_can('vendas_cancelar'))
      and (select private.can_see_application(s.application_id))));
$$;
