CREATE OR REPLACE FUNCTION public.operator_function_reply_support(p_ticket_id uuid, p_body text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_ticket public.support_tickets;
begin
  if not private.operator_function_can('reply_support_ticket') then raise exception 'support access required' using errcode='42501'; end if;
  if p_body is null or length(trim(p_body)) not between 1 and 4000 then raise exception 'invalid message' using errcode='22023'; end if;
  select * into v_ticket from public.support_tickets t where t.id=p_ticket_id for update;
  if not found or v_ticket.status<>'open' or v_ticket.paused_until>now() or not exists(select 1 from private.operator_function_support_tickets where id=v_ticket.id) then return false; end if;
  insert into public.support_messages(ticket_id,store_id,author_id,from_operator,body)
  values(v_ticket.id,v_ticket.store_id,(select auth.uid()),true,trim(p_body));
  update public.support_tickets set status='answered',last_message_at=now(),closed_at=null,requested_reply_at=null,paused_until=null where id=v_ticket.id;
  perform private.notify_store(v_ticket.store_id,'support.message','/loja/suporte/'||v_ticket.id,null,jsonb_build_object('subject',v_ticket.subject));
  return true;
end $$;
