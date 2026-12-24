CREATE OR REPLACE FUNCTION private.anonymize_store_agenda_contacts() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
 if new.full_name='Titular anonimizado' and old.full_name is distinct from new.full_name and new.phone='' and new.email='' then
  update public.store_agenda_contacts contact set result='[anonimizado]' where
   (contact.source_kind in('quotation_contact','quotation_expiry') and exists(select 1 from public.store_quotations q join public.customers c on c.id=q.customer_id where q.id=contact.source_id and c.cpf=new.cpf))
   or (contact.source_kind='interest' and exists(select 1 from public.customer_purchase_interests i where i.id=contact.source_id and i.cpf=new.cpf))
   or (contact.source_kind='aftersale' and exists(select 1 from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id where s.id=contact.sale_id and c.cpf=new.cpf));
 end if;
 return new;
end$$;
