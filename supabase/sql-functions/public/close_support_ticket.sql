CREATE OR REPLACE FUNCTION public.close_support_ticket(p_ticket_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_operator boolean := (select private.is_operator());
begin
  if not (select private.is_operator()) and (not (select private.store_can('suporte_editar')) or not (select private.store_support_ticket_visible(p_ticket_id))) then raise exception 'access denied' using errcode = '42501'; end if;
  update public.support_tickets set status = 'closed', closed_at = now()
  where id = p_ticket_id and status <> 'closed'
    and (v_operator or store_id = (select private.current_store_id()));
  if not found then raise exception 'ticket not found' using errcode = '42501'; end if;
end;
$$;
