CREATE OR REPLACE FUNCTION private.freeze_asaas_transfer_fee() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $_$
begin
 if TG_OP='UPDATE' and old.transfer_fee_recorded_at is not null then
  new.transfer_fee_cents:=old.transfer_fee_cents;
  new.transfer_fee_recorded_at:=old.transfer_fee_recorded_at;
 else
  new.transfer_fee_cents:=null; new.transfer_fee_recorded_at:=null;
  if new.kind='transfer' and new.result->>'remoteStatus'='DONE'
   and coalesce(new.result->>'transferFeeCents','') ~ '^[0-9]{1,11}$' then
   new.transfer_fee_cents:=(new.result->>'transferFeeCents')::bigint;
   new.transfer_fee_recorded_at:=now();
  end if;
 end if;
 return new;
end $_$;
