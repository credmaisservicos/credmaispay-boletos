CREATE OR REPLACE FUNCTION public.register_support_attachment(p_ticket_id uuid, p_object_path text, p_file_name text, p_mime text, p_size bigint) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid; v_operator boolean := (select private.is_operator()); v_id uuid;
begin
  if not (select private.is_operator()) and (not (select private.store_can('suporte_editar')) or not (select private.store_support_ticket_visible(p_ticket_id))) then raise exception 'access denied' using errcode = '42501'; end if;
  select store_id into v_store from public.support_tickets where id = p_ticket_id and status <> 'closed';
  if v_store is null then raise exception 'ticket not found or closed' using errcode = 'P0002'; end if;
  if not (v_operator or coalesce(v_store = (select private.current_store_id()), false)) then raise exception 'access denied' using errcode = '42501'; end if;
  if (select count(*) from public.support_attachments where ticket_id = p_ticket_id) >= 20 then raise exception 'too many attachments' using errcode = '22023'; end if;
  insert into public.support_attachments (ticket_id, store_id, from_operator, uploaded_by, object_path, file_name, mime_type, file_size_bytes)
  values (p_ticket_id, v_store, v_operator, (select auth.uid()), p_object_path, left(trim(p_file_name), 120), p_mime, p_size)
  returning id into v_id;
  update public.support_tickets set last_message_at = now(), status = case when v_operator then 'answered' else 'open' end where id = p_ticket_id;
  return v_id;
end$$;
