-- Keep the inbox's rolling window separate from the calendar window of the service report.
create function public.operator_customer_inbox_metrics()
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  v_since timestamptz := now() - interval '720 hours';
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode='42501'; end if;

  return (
    with recent as materialized (
      select r.id,r.kind,r.created_at,r.responded_at,r.feedback
      from public.customer_requests r
      where r.created_at>=v_since
    ), summary as (
      select count(r.responded_at) as responded_count,
        avg(greatest(0,extract(epoch from date_trunc('milliseconds',r.responded_at)
          - date_trunc('milliseconds',r.created_at))*1000)) filter(where r.responded_at is not null) as average_response_ms,
        count(r.feedback) as rating_count,
        avg(r.feedback) filter(where r.feedback between 1 and 5) as average_rating
      from recent r
    ), days as (
      select (r.created_at at time zone 'America/Sao_Paulo')::date as day,count(*) as total
      from recent r group by 1
    ), kind_totals as (
      select distinct on (r.kind) r.kind,count(*) over(partition by r.kind) as total,r.created_at,r.id
      from recent r order by r.kind,r.created_at desc,r.id
    ), kinds as (
      -- The default categories come first in a tie. Other kinds follow the order of their latest request.
      select coalesce(k.kind,d.kind) as kind,coalesce(k.total,0) as total,
        row_number() over(order by coalesce(k.total,0) desc,d.position,k.created_at desc,k.id) as position
      from kind_totals k full join (values ('segunda_via',1),('renegociacao',2),('atualizar_dados',3),('duvida',4)) d(kind,position)
        on d.kind=k.kind
      order by position limit 5
    )
    select to_jsonb(s) || jsonb_build_object(
      'days',(select jsonb_agg(jsonb_build_object('day',v_today - g.offset_days,'count',coalesce(d.total,0)) order by g.offset_days desc)
        from generate_series(0,13) g(offset_days) left join days d on d.day=v_today - g.offset_days),
      'kinds',(select jsonb_agg(jsonb_build_object('kind',k.kind,'count',k.total) order by k.position) from kinds k)
    )
    from summary s
  );
end;
$$;

revoke all on function public.operator_customer_inbox_metrics() from public,anon,authenticated,service_role;
grant execute on function public.operator_customer_inbox_metrics() to authenticated;
notify pgrst,'reload schema';
