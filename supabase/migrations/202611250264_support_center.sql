-- Extend the existing support workflow without changing the RPCs used by older releases.
alter table public.support_tickets
  add column payout_id uuid references public.store_payouts(id) on delete set null,
  add column fee_id uuid references public.store_fees(id) on delete set null,
  add column requested_reply_at timestamptz,
  add column paused_until timestamptz,
  add column rating smallint check (rating between 1 and 5),
  add column rating_comment text check (length(rating_comment) <= 500),
  add constraint support_ticket_single_reference check (num_nonnulls(application_id, payout_id, fee_id) <= 1);

alter table public.support_tickets drop constraint support_tickets_category_check;
alter table public.support_tickets add constraint support_tickets_category_check check (
  category in ('solicitacao', 'documentos', 'vendas', 'contrato', 'repasse', 'antecipacao', 'mensalidade', 'cobranca', 'acesso', 'cadastro', 'sistema', 'outro')
);
create index support_tickets_payout_idx on public.support_tickets (payout_id) where payout_id is not null;
create index support_tickets_fee_idx on public.support_tickets (fee_id) where fee_id is not null;
create index support_ticket_unread_idx on public.user_notifications (user_id, href, created_at)
  where event_type = 'support.message' and read_at is null;

create or replace function public.operator_update_support_ticket(p_id uuid, p_assignee uuid, p_category text, p_priority text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  perform private.assert_active_operator(p_assignee);
  if p_category is null or coalesce(p_priority, '') not in ('normal', 'alta') then
    raise exception 'invalid ticket fields' using errcode = '22023';
  end if;
  update public.support_tickets set assignee_id = p_assignee, category = p_category, priority = p_priority where id = p_id;
  if not found then raise exception 'ticket not found' using errcode = 'P0002'; end if;
end$$;

create function public.open_support_case(
  p_subject text, p_body text, p_category text, p_application_id uuid,
  p_store_id uuid, p_payout_id uuid, p_fee_id uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_operator boolean := (select private.is_operator());
  v_store uuid;
  v_id uuid;
begin
  if num_nonnulls(p_application_id, p_payout_id, p_fee_id) > 1 then
    raise exception 'choose one reference' using errcode = '22023';
  end if;
  v_store := case when v_operator then coalesce(p_store_id, (select store_id from public.applications where id = p_application_id))
    else (select private.current_store_id()) end;
  if v_store is not null then
    perform pg_advisory_xact_lock(hashtextextended('support-open:' || v_store::text, 0));
  end if;
  if p_payout_id is not null or p_fee_id is not null then
    if v_store is null or not (v_operator or coalesce((select private.store_can('financeiro')), false)) then
      raise exception 'finance scope required' using errcode = '42501';
    end if;
    if (p_payout_id is not null and not exists (select 1 from public.store_payouts where id = p_payout_id and store_id = v_store))
      or (p_fee_id is not null and not exists (select 1 from public.store_fees where id = p_fee_id and store_id = v_store)) then
      raise exception 'reference not found' using errcode = '42501';
    end if;
  end if;
  v_id := public.open_support_ticket(p_subject, p_body, p_application_id, p_store_id);
  update public.support_tickets
  set category = coalesce(p_category, 'outro'), payout_id = p_payout_id, fee_id = p_fee_id
  where id = v_id;
  return v_id;
end$$;

create function public.reply_support_case(p_ticket_id uuid, p_body text, p_request_reply boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.reply_support_ticket(p_ticket_id, p_body);
  update public.support_tickets set requested_reply_at =
    case when p_request_reply and (select private.is_operator()) then last_message_at else null end,
    paused_until = null
  where id = p_ticket_id;
end$$;

-- Status counts share all other filters. Category, owner and priority are applied before pagination.
create function public.support_center_page(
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
        t.created_at, t.last_message_at, t.assignee_id, t.category, t.priority, t.requested_reply_at,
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
        case when v_operator and status = 'open' and not paused and priority = 'alta' then 0 when v_operator and status = 'open' and not paused then 1 else 2 end,
        case when v_operator and status = 'open' and not paused then last_message_at end asc,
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
      'items', coalesce((select jsonb_agg(to_jsonb(r) || jsonb_build_object('unread', exists (
        select 1 from public.user_notifications n
        where n.user_id = (select auth.uid()) and n.event_type = 'support.message'
          and n.read_at is null and n.archived_at is null
          and n.href = (case when v_operator then '/operador/suporte/' else '/loja/suporte/' end) || r.id::text
      )) order by
        case when v_operator and r.status = 'open' and not r.paused and r.priority = 'alta' then 0 when v_operator and r.status = 'open' and not r.paused then 1 else 2 end,
        case when v_operator and r.status = 'open' and not r.paused then r.last_message_at end asc,
        r.last_message_at desc, r.id desc) from page_rows r), '[]'::jsonb)
    )
  );
end$$;

revoke all on function public.support_center_page(text,text,uuid,text,uuid,boolean,text,integer,integer),
  public.open_support_case(text,text,text,uuid,uuid,uuid,uuid), public.reply_support_case(uuid,text,boolean) from public, anon;
grant execute on function public.support_center_page(text,text,uuid,text,uuid,boolean,text,integer,integer),
  public.open_support_case(text,text,text,uuid,uuid,uuid,uuid), public.reply_support_case(uuid,text,boolean) to authenticated;

-- Only rate counters are stored. Assistant prompts and replies are never recorded here.
create table private.support_assistant_usage (
  bucket text not null,
  usage_day date not null,
  calls integer not null check (calls > 0),
  primary key (bucket, usage_day)
);
alter table private.support_assistant_usage enable row level security;
revoke all on private.support_assistant_usage from public, anon, authenticated;

create function public.reserve_support_assistant()
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_day date := (now() at time zone 'UTC')::date;
  v_user_key text := 'user:' || v_user::text;
begin
  if v_user is null or (select private.current_store_id()) is null then return false; end if;
  insert into private.support_assistant_usage (bucket, usage_day, calls)
  values (v_user_key, v_day, 1)
  on conflict (bucket, usage_day) do update set calls = support_assistant_usage.calls + 1
    where support_assistant_usage.calls < 25;
  if not found then return false; end if;
  insert into private.support_assistant_usage (bucket, usage_day, calls)
  values ('daily', v_day, 1)
  on conflict (bucket, usage_day) do update set calls = support_assistant_usage.calls + 1
    where support_assistant_usage.calls < 600;
  return found;
end$$;
revoke all on function public.reserve_support_assistant() from public, anon;
grant execute on function public.reserve_support_assistant() to authenticated;

create table public.support_ticket_events (
  id bigint generated always as identity primary key,
  ticket_id uuid not null,
  store_id uuid not null,
  event_type text not null check (event_type in ('assigned', 'priority', 'category', 'paused', 'resumed', 'closed', 'reopened', 'rated')),
  operator_only boolean not null,
  created_at timestamptz not null default now(),
  foreign key (ticket_id, store_id) references public.support_tickets (id, store_id) on delete cascade
);
create index support_ticket_events_recent_idx on public.support_ticket_events (ticket_id, created_at desc, id desc);
alter table public.support_ticket_events enable row level security;
revoke all on public.support_ticket_events from public, anon, authenticated;
grant select on public.support_ticket_events to authenticated;
create policy support_ticket_events_read on public.support_ticket_events for select to authenticated using (
  (select private.is_operator()) or (not operator_only and store_id = (select private.current_store_id()))
);

create function private.log_support_ticket_changes()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.support_ticket_events (ticket_id, store_id, event_type, operator_only)
  select new.id, new.store_id, changes.event_type, changes.internal
  from (values
    ('assigned', old.assignee_id is distinct from new.assignee_id, true),
    ('priority', old.priority is distinct from new.priority, true),
    ('category', old.category is distinct from new.category, false),
    ('paused', new.paused_until is not null and old.paused_until is distinct from new.paused_until, true),
    ('resumed', old.paused_until is not null and new.paused_until is null, true),
    ('closed', old.status <> 'closed' and new.status = 'closed', false),
    ('reopened', old.status = 'closed' and new.status <> 'closed', false),
    ('rated', old.rating is null and new.rating is not null, false)
  ) changes(event_type, did_change, internal)
  where changes.did_change;
  return new;
end$$;
revoke all on function private.log_support_ticket_changes() from public, anon, authenticated;
create trigger log_support_ticket_changes after update on public.support_tickets
  for each row execute function private.log_support_ticket_changes();

create function public.manage_support_case(p_id uuid, p_operation text, p_rating integer, p_comment text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_operation = 'avaliar' then
    if p_rating is null or p_rating not between 1 and 5 or length(coalesce(p_comment, '')) > 500 then
      raise exception 'invalid rating' using errcode = '22023';
    end if;
    update public.support_tickets set rating = p_rating, rating_comment = nullif(trim(p_comment), '')
    where id = p_id and store_id = (select private.current_store_id()) and status = 'closed' and rating is null;
  else
    if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
    if p_operation = 'escalonar' then
      update public.support_tickets set priority = 'alta', paused_until = null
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
revoke all on function public.manage_support_case(uuid,text,integer,text) from public, anon;
grant execute on function public.manage_support_case(uuid,text,integer,text) to authenticated;
