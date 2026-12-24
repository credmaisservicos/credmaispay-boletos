CREATE OR REPLACE FUNCTION public.support_center_page(p_filter text, p_query text, p_store_id uuid, p_category text, p_owner uuid, p_unassigned boolean, p_priority text, p_page integer, p_page_size integer) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare v_operator boolean := (select private.is_operator());
begin
  if not v_operator and (select private.current_store_id()) is null then
    raise exception 'access denied' using errcode = '42501';
  end if;
  if p_filter is null or p_filter not in ('responder', 'aguardando', 'abertos', 'encerrados', 'todos', 'pausados')
    or p_page is null or p_page not between 1 and 1000000
    or p_page_size is null or p_page_size not between 1 and 100
    or length(coalesce(p_query, '')) > 100 then
    raise exception 'invalid filters' using errcode = '22023';
  end if;
  return (
    with candidates as materialized (
      select t.id, t.store_id, t.application_id, t.subject, t.status, t.opened_by_operator,
        t.created_at, t.last_message_at, t.assignee_id, t.category, t.priority, t.requested_reply_at, t.response_waiting_since,
        coalesce(v_operator and t.paused_until > now() and t.status <> 'closed', false) as paused,
        t.paused_until, s.name as store_name, s.city as store_city, parent.name as parent_name, a.protocol
      from public.support_tickets t
      left join public.stores s on s.id = t.store_id
      left join public.stores parent on parent.id = s.parent_store_id
      left join public.applications a on a.id = t.application_id
      where (not v_operator or (
        (p_store_id is null or t.store_id = p_store_id) and
        (p_category is null or t.category = p_category) and
        (p_owner is null or t.assignee_id = p_owner) and
        (not coalesce(p_unassigned, false) or t.assignee_id is null) and
        (p_priority is null or t.priority = p_priority)
      ))
      and (trim(coalesce(p_query, '')) = '' or
        position(lower(trim(p_query)) in lower(concat_ws(' ', t.subject, s.name, s.city, a.protocol, t.id::text, 'CH-' || right(t.id::text, 8)))) > 0)
    ), filtered as (
      select * from candidates where p_filter = 'todos'
        or (p_filter = 'responder' and status = 'open' and not paused)
        or (p_filter = 'aguardando' and status = 'answered' and not paused)
        or (p_filter = 'pausados' and paused)
        or (p_filter = 'encerrados' and status = 'closed')
        or (p_filter = 'abertos' and status <> 'closed')
    ), page_rows as (
      select * from filtered
      order by
        case when v_operator and status='open' and not paused then case priority when 'critica' then 0 when 'alta' then 1 else 2 end else 3 end,
        case when v_operator and status='open' and not paused then response_waiting_since end asc,
        last_message_at desc, id desc
      limit p_page_size offset (p_page - 1) * p_page_size
    )
    select jsonb_build_object(
      'count', (select count(*) from filtered),
      'counts', (select jsonb_build_object('responder', count(*) filter (where status = 'open' and not paused),
        'aguardando', count(*) filter (where status = 'answered' and not paused),
        'pausados', count(*) filter (where paused),
        'encerrados', count(*) filter (where status = 'closed'),
        'abertos', count(*) filter (where status <> 'closed'), 'todos', count(*)) from candidates),
      'items', coalesce((select jsonb_agg(to_jsonb(r) || jsonb_build_object('response_due_at',private.support_response_due(r.response_waiting_since,r.priority),'unread', exists (
        select 1 from public.user_notifications n
        where n.user_id = (select auth.uid()) and n.event_type = 'support.message'
          and n.read_at is null and n.archived_at is null
          and n.href = (case when v_operator then '/operador/suporte/' else '/loja/suporte/' end) || r.id::text
      )) order by
        case when v_operator and r.status='open' and not r.paused then case r.priority when 'critica' then 0 when 'alta' then 1 else 2 end else 3 end,
        case when v_operator and r.status='open' and not r.paused then r.response_waiting_since end asc,
        r.last_message_at desc, r.id desc) from page_rows r), '[]'::jsonb)
    )
  );
end$$;
