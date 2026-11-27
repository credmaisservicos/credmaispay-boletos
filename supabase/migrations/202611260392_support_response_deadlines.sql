alter table public.support_tickets drop constraint support_tickets_priority_check;
alter table public.support_tickets add constraint support_tickets_priority_check check(priority in ('normal','alta','critica'));
alter table public.support_tickets add column response_waiting_since timestamptz;
update public.support_tickets set response_waiting_since=last_message_at where status='open';

create function private.track_support_response_wait()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.status<>'open' then
    new.response_waiting_since:=null;
  elsif tg_op='UPDATE' and old.status='open' then
    new.response_waiting_since:=coalesce(old.response_waiting_since,old.last_message_at);
  else
    new.response_waiting_since:=greatest(now(),new.last_message_at);
  end if;
  return new;
end;
$$;
revoke all on function private.track_support_response_wait() from public,anon,authenticated,service_role;
create trigger track_support_response_wait before insert or update of status,last_message_at,response_waiting_since
  on public.support_tickets for each row execute function private.track_support_response_wait();

create function private.support_response_due(p_since timestamptz,p_priority text)
returns timestamptz language plpgsql stable strict set search_path='' as $$
declare v_due timestamp;
begin
  if p_priority='critica' then return p_since+interval '1 hour'; end if;
  if p_priority='alta' then return p_since+interval '4 hours'; end if;
  v_due:=(p_since at time zone 'America/Sao_Paulo')+interval '1 day';
  while extract(isodow from v_due)>5 or exists(select 1 from public.holidays h where h.day=v_due::date) loop
    v_due:=v_due+interval '1 day';
  end loop;
  return v_due at time zone 'America/Sao_Paulo';
end;
$$;
revoke all on function private.support_response_due(timestamptz,text) from public,anon,authenticated,service_role;
grant execute on function private.support_response_due(timestamptz,text) to authenticated;

create function public.support_response_deadline(p_id uuid)
returns timestamptz language sql stable security invoker set search_path='' as $$
  select private.support_response_due(t.response_waiting_since,t.priority)
  from public.support_tickets t where t.id=p_id and t.status='open';
$$;
revoke all on function public.support_response_deadline(uuid) from public,anon,authenticated,service_role;
grant execute on function public.support_response_deadline(uuid) to authenticated;

create or replace function public.operator_update_support_ticket(p_id uuid,p_assignee uuid,p_category text,p_priority text)
returns void language plpgsql security definer set search_path='' as $$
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

create or replace function public.support_center_page(
  p_filter text, p_query text, p_store_id uuid, p_category text,
  p_owner uuid, p_unassigned boolean, p_priority text, p_page integer, p_page_size integer
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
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

create or replace function public.manage_support_case(p_id uuid, p_operation text, p_rating integer, p_comment text)
returns void language plpgsql security definer set search_path = '' as $$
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
