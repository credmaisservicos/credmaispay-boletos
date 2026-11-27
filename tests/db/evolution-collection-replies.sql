-- requires: store-delivery-isolation.sql
-- Store-isolated synthetic reply linkage and opt-out. No provider is called.
do $$
declare
  v_store uuid := current_setting('qa.delivery.store_a')::uuid;
  v_sale uuid := current_setting('qa.delivery.sale_a')::uuid;
  v_customer uuid := current_setting('qa.delivery.customer_a')::uuid;
  v_other uuid := current_setting('qa.delivery.customer_b')::uuid;
  v_installment uuid := gen_random_uuid();
  v_job uuid := gen_random_uuid();
  v_jid text := '5511980007000@s.whatsapp.net';
  v_cpf text;
begin
  update public.customers set phone='(11) 98000-7000' where id=v_customer returning cpf into v_cpf;
  insert into public.installments(id,store_id,sale_id,installment_number,due_on,amount_cents,status,boleto_url)
    values(v_installment,v_store,v_sale,1,current_date-3,10000,'issued','https://boleto.example.invalid/reply');
  insert into public.notification_jobs(id,store_id,installment_id,channel,scheduled_on,reminder_kind,status)
    values(v_job,v_store,v_installment,'whatsapp',current_date,'overdue_3','sending');
  if has_function_privilege('anon','public.process_evolution_collection_reply(text,text,text,text,timestamptz,text)','execute')
    or has_function_privilege('authenticated','public.record_evolution_collection_link(uuid,text,text,text)','execute') then
    raise exception 'application users can bypass the authenticated webhook';
  end if;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  update public.customers set phone='5511980007000' where id=v_other;
  set local role service_role;
  if public.record_evolution_collection_link(v_job,'qa','outgoing',v_jid) then raise exception 'correlation recorded for a shared number'; end if;
  reset role;
  update public.customers set phone='' where id=v_other;
  set local role service_role;
  if public.record_evolution_collection_link(v_job,'qa','outgoing','5511980007001@s.whatsapp.net')
    or not public.record_evolution_collection_link(v_job,'qa','outgoing',v_jid) then
    raise exception 'outgoing receipt must match the queued customer';
  end if;
  if public.process_evolution_collection_reply('qa','wrong-quote','another',v_jid,now(),'SAIR') is distinct from 'ignored'
    or public.process_evolution_collection_reply('qa','wrong-jid','outgoing','5511980007001@s.whatsapp.net',now(),'SAIR') is distinct from 'ignored'
    or public.process_evolution_collection_reply('other','wrong-instance','outgoing',v_jid,now(),'SAIR') is distinct from 'ignored' then
    raise exception 'reply did not enforce quote, JID and instance together';
  end if;
  reset role;

  update public.customers set phone='5511980007000' where id=v_other;
  set local role service_role;
  if public.process_evolution_collection_reply('qa','ambiguous','outgoing',v_jid,now(),'SAIR') is distinct from 'ignored'
    or public.process_evolution_collection_reply('qa','ambiguous-text','outgoing',v_jid,now(),'Ajuda com a parcela') is distinct from 'ignored' then
    raise exception 'shared phone authorized a write';
  end if;
  reset role;
  if exists (select 1 from private.evolution_collection_replies)
    or exists (select 1 from public.contact_optouts where cpf=v_cpf)
    or exists (select 1 from public.customer_requests where sale_id=v_sale) then
    raise exception 'invalid or ambiguous events left a customer record';
  end if;
  update public.customers set phone='' where id=v_other;
  update public.customers set phone='11980007002' where id=v_customer;
  set local role service_role;
  if public.process_evolution_collection_reply('qa','changed','outgoing',v_jid,now(),'SAIR') is distinct from 'ignored' then
    raise exception 'old number could change contact preferences';
  end if;
  reset role;
  update public.customers set phone='11980007000' where id=v_customer;

  set local role service_role;
  if public.process_evolution_collection_reply('qa','incoming','outgoing',v_jid,now(),'Ajuda com a parcela') is distinct from 'recorded' then
    raise exception 'valid reply did not create a customer support request';
  end if;
  if public.process_evolution_collection_reply('qa','incoming','outgoing',v_jid,now(),'Ajuda com a parcela') is distinct from 'duplicate' then
    raise exception 'webhook retry was not idempotent';
  end if;
  if public.process_evolution_collection_reply('qa','optout','outgoing',v_jid,now(),' sair ') is distinct from 'opted_out' then
    raise exception 'valid reply did not record channel opt-out';
  end if;
  reset role;
  if (select count(*) from public.customer_requests where sale_id=v_sale and cpf=v_cpf and kind='duvida' and message like 'Recebido pelo WhatsApp%') <> 1
    or (select count(*) from public.contact_optouts where cpf=v_cpf and channel='whatsapp') <> 1
    or exists (select 1 from public.customer_sessions where cpf=v_cpf)
    or exists (select 1 from public.contact_optouts where cpf=v_cpf and channel in ('email','all')) then
    raise exception 'linked reply did not preserve sale, channel or session isolation';
  end if;
  update private.evolution_collection_links set expires_at=now()-interval '1 second' where job_id=v_job;
  set local role service_role;
  if public.purge_expired_evolution_collection_links(200) <> 1
    or public.process_evolution_collection_reply('qa','after-expiry','outgoing',v_jid,now(),'SAIR') is distinct from 'ignored' then
    raise exception 'expired reply correlation remained active';
  end if;
  reset role;
  if exists (select 1 from private.evolution_collection_replies) then raise exception 'expired delivery identifiers were retained'; end if;
end;
$$;
