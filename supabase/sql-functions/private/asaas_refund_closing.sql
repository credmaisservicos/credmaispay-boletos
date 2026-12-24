CREATE OR REPLACE FUNCTION private.asaas_refund_closing(p_from timestamp with time zone, p_to timestamp with time zone) RETURNS TABLE(store_id uuid, received_cents bigint, received_count bigint, late_charges_cents bigint, refunded_cents bigint)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select x.store_id,sum(x.received)::bigint,sum(x.receipts)::bigint,sum(x.late)::bigint,sum(x.refunded)::bigint
  from (
    select i.store_id,e.amount_cents as received,1 as receipts,
      (r.original_settlement->>'late_charges_cents')::bigint as late,0::bigint as refunded
    from private.asaas_installment_refunds r join public.provider_webhook_events e on e.id=r.payment_event_id
    join public.installments i on i.id=r.installment_id
    where r.original_settlement is not null and e.provider_paid_at>=p_from and e.provider_paid_at<p_to
    union all
    select i.store_id,0,0,0,r.refund_cents
    from private.asaas_installment_refunds r join public.installments i on i.id=r.installment_id
    where r.created_at>=p_from and r.created_at<p_to
  ) x group by x.store_id;
$$;
