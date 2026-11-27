-- Reclaimed statements can retain earlier tokens with a new finish time. Only the first attempt is attributable.
create index statement_runs_first_measured_finish_idx on public.application_statement_runs(finished_at)
  where finished_at is not null and attempts=1 and model<>'' and input_tokens>=0 and output_tokens>=0
    and (input_tokens>0 or output_tokens>0);

create function public.operator_statement_ai_usage(p_from date,p_to date,p_store_id uuid,p_segment text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_from timestamptz;
  v_to timestamptz;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance access required' using errcode='42501'; end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_from<date '0001-01-01' or p_to<p_from
    or p_to>(now() at time zone 'America/Sao_Paulo')::date or p_to-p_from>800 or (p_segment is not null and p_segment !~ '^[a-z0-9_-]{1,40}$') then
    raise exception 'invalid statement usage filters' using errcode='22023'; end if;
  v_from:=p_from::timestamp at time zone 'America/Sao_Paulo';
  v_to:=(p_to+1)::timestamp at time zone 'America/Sao_Paulo';
  return (
    with measured as (
      select date_trunc('month',r.finished_at at time zone 'America/Sao_Paulo')::date month_start,
        count(*) statement_count,sum(r.input_tokens) input_tokens,sum(r.output_tokens) output_tokens
      from public.application_statement_runs r join public.stores s on s.id=r.store_id
      where r.finished_at>=v_from and r.finished_at<v_to and r.attempts=1 and r.model<>''
        and r.input_tokens>=0 and r.output_tokens>=0 and (r.input_tokens>0 or r.output_tokens>0)
        and (p_store_id is null or s.id=p_store_id) and (p_segment is null or s.segment=p_segment)
      group by 1
    ), months as (
      select generate_series(date_trunc('month',p_from::timestamp),date_trunc('month',p_to::timestamp),interval '1 month')::date month_start
    )
    select jsonb_agg(jsonb_build_object('month',m.month_start,
      'statement_count',coalesce(u.statement_count,0),'input_tokens',coalesce(u.input_tokens,0),
      'output_tokens',coalesce(u.output_tokens,0)) order by m.month_start)
    from months m left join measured u using(month_start)
  );
end;
$$;

revoke all on function public.operator_statement_ai_usage(date,date,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.operator_statement_ai_usage(date,date,uuid,text) to authenticated;
notify pgrst,'reload schema';
