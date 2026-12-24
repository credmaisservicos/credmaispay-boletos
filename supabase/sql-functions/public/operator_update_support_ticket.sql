CREATE OR REPLACE FUNCTION public.operator_update_support_ticket(p_id uuid, p_assignee uuid, p_category text, p_priority text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode='42501'; end if;
  perform private.assert_active_operator(p_assignee);
  if p_category is null or coalesce(p_priority,'') not in ('normal','alta','critica') then
    raise exception 'invalid ticket fields' using errcode='22023';
  end if;
  update public.support_tickets set assignee_id=p_assignee,category=p_category,priority=p_priority where id=p_id;
  if not found then raise exception 'ticket not found' using errcode='P0002'; end if;
end;
$$;
