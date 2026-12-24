CREATE OR REPLACE FUNCTION public.operator_function_support(p_page integer DEFAULT 1, p_ticket_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_count bigint; v_page integer; v_ticket record;
begin
  if not private.operator_function_can('support_read') then raise exception 'support access required' using errcode='42501'; end if;
  if p_ticket_id is not null then
    select t.* into v_ticket from private.operator_function_support_tickets t where t.id=p_ticket_id;
    if not found then return null; end if;
    select count(*) into v_count from public.support_messages m where m.ticket_id=v_ticket.id and m.store_id=v_ticket.store_id;
    v_page:=greatest(1,least(coalesce(p_page,1),greatest(1,ceil(v_count/25.0)::integer)));
    return jsonb_build_object('page',v_page,'count',v_count,'ticket',jsonb_build_object('id',v_ticket.id,'status',v_ticket.status,
      'can_reply',v_ticket.status='open' and (v_ticket.paused_until is null or v_ticket.paused_until<=now()),
      'subject',private.operator_function_safe_support_text(v_ticket.subject),'store_name',v_ticket.store_name),
      'items',coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at desc,m.id desc) from (
        select x.id,x.from_operator,x.created_at,private.operator_function_safe_support_text(x.body) as body
        from public.support_messages x where x.ticket_id=v_ticket.id and x.store_id=v_ticket.store_id
        order by x.created_at desc,x.id desc offset (v_page-1)::bigint*25 limit 25
      ) m),'[]'::jsonb));
  end if;
  select count(*) into v_count from private.operator_function_support_tickets t where t.status='open';
  v_page:=greatest(1,least(coalesce(p_page,1),greatest(1,ceil(v_count/25.0)::integer)));
  return jsonb_build_object('page',v_page,'count',v_count,'items',coalesce((select jsonb_agg(to_jsonb(t) order by t.last_message_at,t.id) from (
    select t.id,private.operator_function_safe_support_text(t.subject) as subject,t.priority,t.store_name,t.last_message_at
    from private.operator_function_support_tickets t where t.status='open' order by t.last_message_at,t.id offset (v_page-1)::bigint*25 limit 25
  ) t),'[]'::jsonb));
end $$;
