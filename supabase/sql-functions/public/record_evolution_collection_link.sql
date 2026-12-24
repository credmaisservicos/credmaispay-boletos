CREATE OR REPLACE FUNCTION public.record_evolution_collection_link(p_job_id uuid, p_instance text, p_message_id text, p_jid text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_customer_id uuid; v_sale_id uuid; v_cpf text; v_number text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_instance is null or p_instance !~ '^[A-Za-z0-9_-]{1,63}$'
    or p_message_id is null or p_message_id !~ '^[A-Za-z0-9._:-]{1,160}$'
    or p_jid is null or p_jid !~ '^55[0-9]{10,11}@s\.whatsapp\.net$' then return false; end if;
  v_number := split_part(p_jid, '@', 1);
  select s.id,c.id,c.cpf into v_sale_id,v_customer_id,v_cpf from public.notification_jobs j
  left join public.installments i on i.id = j.installment_id and i.store_id = j.store_id
  left join public.agreement_installments ai on ai.id = j.agreement_installment_id and ai.store_id = j.store_id
  left join public.agreements ag on ag.id = ai.agreement_id and ag.store_id = j.store_id
  join public.sales s on s.id = coalesce(i.sale_id, ag.sale_id) and s.store_id = j.store_id and s.status = 'active'
  join public.applications a on a.id = s.application_id and a.store_id = s.store_id
  join public.customers c on c.id = a.customer_id and c.store_id = a.store_id
  where j.id = p_job_id and j.channel = 'whatsapp' and j.status = 'sending'
    and private.evolution_br_number(c.phone) = v_number;
  if not found then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_cpf,0));
  if not exists (select 1 from public.customers c where id = v_customer_id and cpf = v_cpf and private.evolution_br_number(c.phone) = v_number)
    or exists (select 1 from public.customers c where c.cpf <> v_cpf and private.evolution_br_number(c.phone) = v_number) then
    return false;
  end if;

  insert into private.evolution_collection_links(job_id,instance,message_sha256,recipient_sha256,sale_id,customer_id)
  values(p_job_id,p_instance,encode(extensions.digest(p_message_id,'sha256'),'hex'),
    encode(extensions.digest(p_jid,'sha256'),'hex'),v_sale_id,v_customer_id)
  on conflict do nothing;
  return found;
end;
$_$;
