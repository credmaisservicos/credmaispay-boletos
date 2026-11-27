create index customer_requests_created_at_idx on public.customer_requests(created_at);
create index support_tickets_created_at_idx on public.support_tickets(created_at);
create index support_messages_first_operator_idx on public.support_messages(ticket_id,created_at,id) include(author_id)
  where from_operator;

-- Invoker permissions retain the ticket, message and store visibility used by the operator's lists.
create function public.operator_service_report()
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  v_since timestamptz := (((now() at time zone 'America/Sao_Paulo')::date - 30)::timestamp at time zone 'America/Sao_Paulo');
  v_names jsonb := '{}'::jsonb;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode='42501'; end if;
  if (select private.operator_can('admin')) then
    select coalesce(jsonb_object_agg(team.user_id::text,team.email),'{}'::jsonb)
      into v_names from public.operator_team() team;
  end if;

  return (
    with requests as materialized (
      select r.status,r.responded_by as author_id,
        extract(epoch from date_trunc('milliseconds',r.responded_at)-date_trunc('milliseconds',r.created_at))*1000 as response_ms
      from public.customer_requests r where r.created_at>=v_since
    ), tickets as materialized (
      select t.status,t.store_id,t.category,t.opened_by_operator,reply.author_id,
        extract(epoch from date_trunc('milliseconds',reply.created_at)-date_trunc('milliseconds',t.created_at))*1000 as response_ms
      from public.support_tickets t
      left join lateral (
        select m.author_id,m.created_at from public.support_messages m
        where not t.opened_by_operator and m.ticket_id=t.id and m.from_operator
        order by m.created_at,m.id limit 1
      ) reply on true
      where t.created_at>=v_since
    ), request_summary as (
      select count(*) as total, count(*) filter(where r.status='open') as open,
        count(*) filter(where r.status='answered') as answered, count(*) filter(where r.status='closed') as closed,
        count(r.response_ms) as response_count,avg(r.response_ms) as average_ms
      from requests r
    ), ticket_summary as (
      select count(*) as total, count(*) filter(where t.status='open') as open,
        count(*) filter(where t.status='answered') as answered, count(*) filter(where t.status='closed') as closed,
        count(t.response_ms) as response_count,avg(t.response_ms) as average_ms
      from tickets t
    ), responses as (
      select r.author_id,r.response_ms,true as customer_request from requests r
      union all
      select t.author_id,t.response_ms,false from tickets t
    ), agents as (
      select r.author_id,
        count(*) filter(where r.customer_request) as requests,avg(r.response_ms) filter(where r.customer_request) as request_average_ms,
        count(*) filter(where not r.customer_request) as tickets,avg(r.response_ms) filter(where not r.customer_request) as ticket_average_ms
      from responses r where r.author_id is not null and r.response_ms is not null
      group by r.author_id
    ), category_rank as (
      select coalesce(t.category,'outro') as key,count(*) as total from tickets t where not t.opened_by_operator
      group by 1 order by total desc,key limit 8
    ), store_rank as (
      select t.store_id,count(*) as total from tickets t where not t.opened_by_operator
      group by t.store_id order by total desc,t.store_id limit 8
    )
    select jsonb_build_object(
      'requests',(select to_jsonb(r) from request_summary r),
      'tickets',(select to_jsonb(t) from ticket_summary t),
      'agents',coalesce((select jsonb_agg(jsonb_build_object(
        'label',coalesce(v_names->>a.author_id::text,'Operador …'||right(a.author_id::text,6)),
        'requests',a.requests,'request_average_ms',a.request_average_ms,'tickets',a.tickets,'ticket_average_ms',a.ticket_average_ms
      ) order by (a.requests+a.tickets) desc,a.author_id) from agents a),'[]'::jsonb),
      'categories',coalesce((select jsonb_agg(to_jsonb(c) order by c.total desc,c.key) from category_rank c),'[]'::jsonb),
      'stores',coalesce((select jsonb_agg(jsonb_build_object(
        'label',coalesce(nullif(concat_ws(' · ',nullif(s.name,''),nullif(s.city,'')),''),'Loja'),'total',r.total
      ) order by r.total desc,r.store_id) from store_rank r left join public.stores s on s.id=r.store_id),'[]'::jsonb)
    )
  );
end;
$$;

revoke all on function public.operator_service_report() from public,anon,authenticated,service_role;
grant execute on function public.operator_service_report() to authenticated;
notify pgrst,'reload schema';
