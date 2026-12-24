CREATE OR REPLACE FUNCTION private.require_asaas_dispute_outcome() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $_$
begin
  if new.kind='payment' and new.ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    if exists(select 1 from public.provider_webhook_events e where e.id=new.ref::uuid
      and e.provider='asaas' and e.outcome in ('asaas:PAYMENT_CHARGEBACK_REQUESTED','asaas:PAYMENT_CHARGEBACK_DISPUTE','asaas:PAYMENT_AWAITING_CHARGEBACK_REVERSAL')
      and not private.asaas_dispute_resolved(e.charge_id,e.received_at)) then
      raise exception 'Asaas dispute outcome pending' using errcode='22023';
    end if;
  end if;
  return new;
end;
$_$;
