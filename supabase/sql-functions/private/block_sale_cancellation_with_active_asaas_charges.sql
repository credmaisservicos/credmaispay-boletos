CREATE OR REPLACE FUNCTION private.block_sale_cancellation_with_active_asaas_charges() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.status <> 'cancelled' or old.status is not distinct from 'cancelled' then return new; end if;
  if new.cancellation_pending_at is null or new.cancellation_pending_at <= now() - interval '10 minutes' then
    raise exception 'sale_cancellation_reservation_required' using errcode = '22023';
  end if;
  if private.sale_cancel_blocker(new.id) is not null then
    raise exception 'sale_not_cancellable:%', private.sale_cancel_blocker(new.id) using errcode = '22023';
  end if;
  if exists (
    select 1 from public.asaas_operations o
    where o.kind = 'charge' and o.state in ('creating', 'created', 'uncertain')
      and (
        o.target_reference in ('entry:' || new.id::text, 'payoff:' || new.id::text, 'bundle:' || new.id::text)
        or exists (
          select 1 from public.installments i
          where i.sale_id = new.id and o.target_reference = 'installment:' || i.id::text
        )
        or exists (
          select 1 from public.agreement_installments ai join public.agreements a on a.id = ai.agreement_id
          where a.sale_id = new.id and o.target_reference = 'agreement_installment:' || ai.id::text
        )
      )
  ) then
    raise exception 'sale_has_active_asaas_charge' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.pix_automatic_authorizations a
    where a.sale_id = new.id and a.status in ('created', 'active')
  ) then
    raise exception 'sale_has_active_pix_automatic_authorization' using errcode = '22023';
  end if;
  new.cancellation_pending_at := null;
  return new;
end;
$$;
