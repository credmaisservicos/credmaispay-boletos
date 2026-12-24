CREATE OR REPLACE FUNCTION public.manage_support_case(p_id uuid, p_operation text, p_rating integer, p_comment text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_operator()) and (not (select private.store_can('suporte_editar')) or not (select private.store_support_ticket_visible(p_id))) then raise exception 'access denied' using errcode = '42501'; end if;
  if p_operation = 'avaliar' then
    if p_rating is null or p_rating not between 1 and 5 or length(coalesce(p_comment, '')) > 500 then
      raise exception 'invalid rating' using errcode = '22023';
    end if;
    update public.support_tickets set rating = p_rating, rating_comment = nullif(trim(p_comment), '')
    where id = p_id and store_id = (select private.current_store_id()) and status = 'closed' and rating is null;
  else
    if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
    if p_operation = 'escalonar' then
      update public.support_tickets set priority = case priority when 'normal' then 'alta' else 'critica' end, paused_until = null
      where id = p_id and status <> 'closed';
    elsif p_operation in ('pausar_1h', 'pausar_24h', 'retomar') then
      update public.support_tickets set paused_until = case p_operation when 'pausar_1h' then now() + interval '1 hour'
        when 'pausar_24h' then now() + interval '24 hours' else null end
      where id = p_id and status <> 'closed';
    else
      raise exception 'unknown support operation' using errcode = '22023';
    end if;
  end if;
  if not found then raise exception 'ticket or operation unavailable' using errcode = '42501'; end if;
end$$;
