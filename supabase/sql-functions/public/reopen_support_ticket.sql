CREATE OR REPLACE FUNCTION public.reopen_support_ticket(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid;
begin
  if not (select private.is_operator()) and (not (select private.store_can('suporte_editar')) or not (select private.store_support_ticket_visible(p_id))) then raise exception 'access denied' using errcode = '42501'; end if;
  select store_id into v_store from public.support_tickets where id = p_id and status = 'closed';
  if v_store is null then raise exception 'ticket not found or not closed' using errcode = 'P0002'; end if;
  if not ((select private.is_operator()) or coalesce(v_store = (select private.current_store_id()), false)) then raise exception 'access denied' using errcode = '42501'; end if;
  update public.support_tickets set status = case when (select private.is_operator()) then 'answered' else 'open' end, closed_at = null, last_message_at = now() where id = p_id;
end$$;
