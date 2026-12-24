CREATE OR REPLACE FUNCTION private.anonymize_store_module_contacts() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.full_name='Titular anonimizado' and old.full_name is distinct from new.full_name and new.phone='' and new.email='' then
    update public.customer_purchase_interests set contact_name='Titular anonimizado',contact_phone='',description='[anonimizado]',
      stage=case when stage='cancelled' then stage else 'closed' end,updated_at=now() where cpf=new.cpf;
    update public.store_quotations set description='[anonimizado]',updated_at=now() where customer_id in(select id from public.customers where cpf=new.cpf);
    update public.store_aftersale_events set notes='[anonimizado]' where sale_id in(select s.id from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id where c.cpf=new.cpf);
  end if;
  return new;
end; $$;
