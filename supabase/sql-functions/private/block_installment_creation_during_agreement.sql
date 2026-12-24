CREATE OR REPLACE FUNCTION private.block_installment_creation_during_agreement() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_sale uuid; v_number integer;
begin
  if new.kind<>'charge' or new.state<>'creating'
    or new.target_reference !~ '^installment:[0-9a-f-]{36}$' then return new; end if;
  select s.id,i.installment_number into v_sale,v_number
  from public.sales s join public.installments i on i.sale_id=s.id
  where i.id=split_part(new.target_reference,':',2)::uuid for update of s;
  if exists(select 1 from public.sale_payment_creations c
    where c.sale_id=v_sale and c.kind='agreement' and c.expires_at>now() and v_number=any(c.bundle_numbers)) then
    raise exception 'installment agreement is in progress' using errcode='55P03';
  end if;
  return new;
end;
$_$;
