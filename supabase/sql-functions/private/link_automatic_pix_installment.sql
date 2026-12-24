CREATE OR REPLACE FUNCTION private.link_automatic_pix_installment() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_item uuid;
  v_charge text;
begin
  if new.kind<>'charge' or new.billing_type is distinct from 'PIX'
    or new.state not in ('created','closed') or coalesce(new.remote_id,'') !~ '^pay_[A-Za-z0-9_-]+$'
    or new.target_reference !~ '^installment:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or split_part(new.operation_key,':',1)<>'pix-automatico-'||split_part(new.target_reference,':',2) then return new; end if;

  v_item := split_part(new.target_reference,':',2)::uuid;
  v_charge := 'asaas:'||new.environment||':'||new.remote_id;
  if new.state='created' then
    update public.installments i set provider_charge_id=v_charge
    where i.id=v_item and i.store_id=new.store_id and i.status not in ('paid','cancelled')
      and i.agreement_id is null and i.amount_cents=new.amount_cents
      and i.provider_charge_id is null and i.boleto_url is null and i.pix_copy_paste is null;
  else
    update public.installments i set provider_charge_id=null
    where i.id=v_item and i.store_id=new.store_id and i.status not in ('paid','cancelled')
      and i.provider_charge_id=v_charge and i.boleto_url is null and i.pix_copy_paste is null;
  end if;
  return new;
end $_$;
