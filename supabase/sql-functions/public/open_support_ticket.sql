CREATE OR REPLACE FUNCTION public.open_support_ticket(p_subject text, p_body text, p_application_id uuid DEFAULT NULL::uuid, p_store_id uuid DEFAULT NULL::uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_operator boolean := (select private.is_operator());
  v_store uuid;
  v_ticket uuid;
begin
  if not (select private.is_operator()) and (not (select private.store_can('suporte_editar'))
    or (p_application_id is not null and not ((select private.store_can('propostas_ler')) and (select private.can_see_application(p_application_id))))) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_operator then
    v_store := coalesce(p_store_id, (select store_id from public.applications where id = p_application_id));
    if v_store is null or not exists (select 1 from public.stores where id = v_store) then raise exception 'store required' using errcode = '22023'; end if;
  else
    v_store := (select private.current_store_id());
    if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
    if p_store_id is not null and p_store_id <> v_store then raise exception 'store access required' using errcode = '42501'; end if;
  end if;
  if p_application_id is not null and not exists (select 1 from public.applications where id = p_application_id and store_id = v_store) then
    raise exception 'application not found' using errcode = '22023';
  end if;
  if p_subject is null or length(trim(p_subject)) not between 3 and 140 then raise exception 'invalid subject' using errcode = '22023'; end if;
  if p_body is null or length(trim(p_body)) not between 1 and 4000 then raise exception 'invalid message' using errcode = '22023'; end if;
  if (select count(*) from public.support_tickets where store_id = v_store and status <> 'closed') >= 30 then
    raise exception 'too many open tickets' using errcode = '54000';
  end if;
  insert into public.support_tickets (store_id, application_id, subject, status, opened_by_operator, created_by)
  values (v_store, p_application_id, trim(p_subject), case when v_operator then 'answered' else 'open' end, v_operator, (select auth.uid()))
  returning id into v_ticket;
  insert into public.support_messages (ticket_id, store_id, author_id, from_operator, body)
  values (v_ticket, v_store, (select auth.uid()), v_operator, trim(p_body));
  if v_operator then
    perform private.notify_store(v_store, 'support.message', '/loja/suporte/' || v_ticket, p_application_id, jsonb_build_object('subject', trim(p_subject), 'opened', true));
  else
    perform private.notify_operators(v_store, 'support.message', '/operador/suporte/' || v_ticket, p_application_id, jsonb_build_object('subject', trim(p_subject), 'opened', true));
  end if;
  return v_ticket;
end;
$$;
