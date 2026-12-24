CREATE OR REPLACE FUNCTION public.process_evolution_collection_reply(p_instance text, p_message_id text, p_quoted_id text, p_jid text, p_sent_at timestamp with time zone, p_message text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_link private.evolution_collection_links;
  v_store uuid; v_application uuid; v_cpf text; v_number text; v_request text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_instance is null or p_instance !~ '^[A-Za-z0-9_-]{1,63}$'
    or p_message_id is null or p_message_id !~ '^[A-Za-z0-9._:-]{1,160}$'
    or p_quoted_id is null or p_quoted_id !~ '^[A-Za-z0-9._:-]{1,160}$' or p_message_id = p_quoted_id
    or p_jid is null or p_jid !~ '^55[0-9]{10,11}@s\.whatsapp\.net$'
    or p_sent_at is null or p_sent_at > now() + interval '5 minutes'
    or length(btrim(coalesce(p_message,''))) not between 3 and 1970 then return 'ignored'; end if;
  select * into v_link from private.evolution_collection_links
  where instance = p_instance and message_sha256 = encode(extensions.digest(p_quoted_id,'sha256'),'hex')
    and recipient_sha256 = encode(extensions.digest(p_jid,'sha256'),'hex')
    and expires_at > now() and p_sent_at >= recorded_at - interval '2 minutes'
  for share;
  if not found then return 'ignored'; end if;

  select s.store_id,a.id,c.cpf into v_store,v_application,v_cpf from public.sales s
  join public.applications a on a.id = s.application_id and a.store_id = s.store_id
  join public.customers c on c.id = a.customer_id and c.store_id = a.store_id
  where s.id = v_link.sale_id and s.status = 'active' and c.id = v_link.customer_id;
  if not found then return 'ignored'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_cpf,0));
  v_number := split_part(p_jid,'@',1);
  if not exists (select 1 from public.customers c where id = v_link.customer_id and cpf = v_cpf and private.evolution_br_number(c.phone) = v_number)
    or exists (select 1 from public.customers c where c.cpf <> v_cpf and private.evolution_br_number(c.phone) = v_number) then
    return 'ignored';
  end if;

  insert into private.evolution_collection_replies(instance,message_sha256,link_id)
  values(p_instance,encode(extensions.digest(p_message_id,'sha256'),'hex'),v_link.id) on conflict do nothing;
  if not found then return 'duplicate'; end if;
  if upper(btrim(p_message)) = 'SAIR' then
    insert into public.contact_optouts(cpf,channel,reason)
    values(v_cpf,'whatsapp','Pedido no WhatsApp em resposta a aviso de cobrança') on conflict (cpf,channel) do nothing;
    insert into public.audit_events(store_id,application_id,event_type,details)
    values(v_store,v_application,'support.customer_whatsapp_opted_out',jsonb_build_object('job_id',v_link.job_id));
    return 'opted_out';
  end if;
  v_request := private.create_bound_customer_request(v_cpf,'duvida',v_link.sale_id,E'Recebido pelo WhatsApp\n\n' || btrim(p_message));
  if v_request in ('invalid','invalid_session','too_many') then return 'ignored'; end if;
  insert into public.audit_events(store_id,application_id,event_type,details)
  values(v_store,v_application,'support.customer_whatsapp_received',jsonb_build_object('job_id',v_link.job_id,'request_id',v_request));
  return 'recorded';
end;
$_$;
