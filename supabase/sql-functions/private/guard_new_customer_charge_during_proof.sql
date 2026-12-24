CREATE OR REPLACE FUNCTION private.guard_new_customer_charge_during_proof() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_sale_id uuid; v_new_charge boolean := false;
begin
  if tg_table_name = 'sales' then
    v_sale_id := new.id;
    if tg_op = 'INSERT' then
      v_new_charge := new.entry_charge_id is not null or new.entry_pix_copy_paste is not null or new.entry_charge_expires_at > now();
    else
      v_new_charge := (new.entry_charge_id is distinct from old.entry_charge_id and new.entry_charge_id is not null)
        or (new.entry_pix_copy_paste is distinct from old.entry_pix_copy_paste and new.entry_pix_copy_paste is not null)
        or (new.entry_charge_expires_at is distinct from old.entry_charge_expires_at and new.entry_charge_expires_at > now());
    end if;
  elsif tg_table_name = 'installments' then
    v_sale_id := new.sale_id;
    if tg_op = 'INSERT' then
      v_new_charge := new.provider_charge_id is not null or new.pix_copy_paste is not null or new.pix_expires_at > now()
        or new.boleto_url is not null or new.digitable_line is not null;
    else
      v_new_charge := (new.provider_charge_id is distinct from old.provider_charge_id and new.provider_charge_id is not null)
        or (new.pix_copy_paste is distinct from old.pix_copy_paste and new.pix_copy_paste is not null)
        or (new.pix_expires_at is distinct from old.pix_expires_at and new.pix_expires_at > now())
        or (new.boleto_url is distinct from old.boleto_url and new.boleto_url is not null)
        or (new.digitable_line is distinct from old.digitable_line and new.digitable_line is not null);
    end if;
  elsif tg_table_name = 'agreement_installments' then
    select sale_id into v_sale_id from public.agreements where id = new.agreement_id;
    if tg_op = 'INSERT' then
      v_new_charge := new.pix_charge_id is not null or new.pix_copy_paste is not null or new.pix_expires_at > now()
        or new.boleto_url is not null or new.digitable_line is not null;
    else
      v_new_charge := (new.pix_charge_id is distinct from old.pix_charge_id and new.pix_charge_id is not null)
        or (new.pix_copy_paste is distinct from old.pix_copy_paste and new.pix_copy_paste is not null)
        or (new.pix_expires_at is distinct from old.pix_expires_at and new.pix_expires_at > now())
        or (new.boleto_url is distinct from old.boleto_url and new.boleto_url is not null)
        or (new.digitable_line is distinct from old.digitable_line and new.digitable_line is not null);
    end if;
  end if;

  if v_new_charge and v_sale_id is not null then
    perform 1 from public.sales where id = v_sale_id for update;
    if exists(select 1 from public.sale_payment_creations c where c.sale_id = v_sale_id and c.kind = 'payment_proof' and c.expires_at > now())
      or exists(select 1 from public.customer_requests r where r.sale_id = v_sale_id and r.kind = 'comprovante' and r.status = 'open') then
      raise exception 'payment proof is under review' using errcode = '22023';
    end if;
  end if;
  return new;
end; $$;
