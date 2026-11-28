create table public.provider_request_metrics (
  provider text not null check (provider in ('asaas', 'evolution', 'resend', 'openai', 'anthropic')),
  hour_start timestamptz not null,
  request_count bigint not null check (request_count > 0),
  failure_count bigint not null check (failure_count between 0 and request_count),
  total_ms bigint not null check (total_ms >= 0),
  max_ms integer not null check (max_ms between 0 and 600000),
  primary key (provider, hour_start)
);

alter table public.provider_request_metrics enable row level security;
revoke all on public.provider_request_metrics from public, anon, authenticated, service_role;
grant select on public.provider_request_metrics to authenticated;
create policy provider_request_metrics_operator_read on public.provider_request_metrics
  for select to authenticated using ((select private.is_operator()));

create function public.record_provider_request(p_provider text, p_finished_at timestamptz, p_elapsed_ms integer, p_ok boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_hour timestamptz := pg_catalog.date_trunc('hour', p_finished_at, 'UTC');
  v_request_count bigint;
begin
  if p_finished_at is null or p_finished_at < now() - interval '1 day' or p_finished_at > now() + interval '1 minute'
    or p_elapsed_ms is null or p_elapsed_ms not between 0 and 600000 or p_ok is null then
    raise exception 'invalid provider observation' using errcode = '22023';
  end if;

  insert into public.provider_request_metrics as metric
    (provider, hour_start, request_count, failure_count, total_ms, max_ms)
  values (p_provider, v_hour, 1, case when p_ok then 0 else 1 end, p_elapsed_ms, p_elapsed_ms)
  on conflict (provider, hour_start) do update set
    request_count = metric.request_count + 1,
    failure_count = metric.failure_count + excluded.failure_count,
    total_ms = metric.total_ms + excluded.total_ms,
    max_ms = greatest(metric.max_ms, excluded.max_ms)
  returning request_count into v_request_count;

  -- Prune once when a provider produces the first observation in a new bucket.
  if v_request_count = 1 then
    delete from public.provider_request_metrics
    where provider = p_provider and hour_start < v_hour - interval '14 days';
  end if;
end;
$$;

revoke all on function public.record_provider_request(text, timestamptz, integer, boolean) from public, anon, authenticated;
grant execute on function public.record_provider_request(text, timestamptz, integer, boolean) to service_role;
