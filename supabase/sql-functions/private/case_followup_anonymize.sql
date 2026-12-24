CREATE OR REPLACE FUNCTION private.case_followup_anonymize() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
 if new.full_name='Titular anonimizado' and old.full_name is distinct from new.full_name and new.phone='' and new.email='' then
  update public.case_followup_decisions d set reason='[anonimizado]',public_message='[anonimizado]' where d.request_id in(select id from public.customer_requests where cpf=new.cpf);
  update public.case_followup_updates f set notes='[anonimizado]',public_message=null where f.event_id in(select e.id from public.store_aftersale_events e join public.sales s on s.id=e.sale_id join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id where c.cpf=new.cpf);
 end if;
 return new;
end $$;
