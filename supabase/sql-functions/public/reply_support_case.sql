CREATE OR REPLACE FUNCTION public.reply_support_case(p_ticket_id uuid, p_body text, p_request_reply boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform public.reply_support_ticket(p_ticket_id, p_body);
  update public.support_tickets set requested_reply_at =
    case when p_request_reply and (select private.is_operator()) then last_message_at else null end,
    paused_until = null
  where id = p_ticket_id;
end$$;
