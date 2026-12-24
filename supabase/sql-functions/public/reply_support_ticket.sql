CREATE OR REPLACE FUNCTION public.reply_support_ticket(p_ticket_id uuid, p_body text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_operator boolean := (select private.is_operator());
  v_ticket public.support_tickets;
begin
  if not (select private.is_operator()) and (not (select private.store_can('suporte_editar')) or not (select private.store_support_ticket_visible(p_ticket_id))) then raise exception 'access denied' using errcode = '42501'; end if;
  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  if not found or (not v_operator and v_ticket.store_id is distinct from (select private.current_store_id())) then
    raise exception 'ticket not found' using errcode = '42501';
  end if;
  if p_body is null or length(trim(p_body)) not between 1 and 4000 then raise exception 'invalid message' using errcode = '22023'; end if;
  insert into public.support_messages (ticket_id, store_id, author_id, from_operator, body)
  values (v_ticket.id, v_ticket.store_id, (select auth.uid()), v_operator, trim(p_body));
  update public.support_tickets set status = case when v_operator then 'answered' else 'open' end, last_message_at = now(), closed_at = null
  where id = v_ticket.id;
  if v_operator then
    perform private.notify_store(v_ticket.store_id, 'support.message', '/loja/suporte/' || v_ticket.id, v_ticket.application_id, jsonb_build_object('subject', v_ticket.subject));
  else
    perform private.notify_operators(v_ticket.store_id, 'support.message', '/operador/suporte/' || v_ticket.id, v_ticket.application_id, jsonb_build_object('subject', v_ticket.subject));
  end if;
end;
$$;
