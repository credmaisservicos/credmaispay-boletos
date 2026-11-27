create function public.get_store_api_monthly_usage(p_store_id uuid)
returns table(month_start date,live_requests bigint,test_requests bigint)
language plpgsql stable security definer set search_path='' as $$
declare
  v_store uuid:=(select private.current_store_id());
  v_month timestamp:=date_trunc('month',statement_timestamp() at time zone 'America/Sao_Paulo');
  v_live text:=v_store::text||':live';
  v_test text:=v_store::text||':test';
begin
  if v_store is null or p_store_id is distinct from v_store or not (select private.is_store_admin()) then
    raise exception 'unit administrator required' using errcode='42501';
  end if;

  return query select v_month::date,
    coalesce(sum(b.hits) filter (where b.subject=v_live),0),
    coalesce(sum(b.hits) filter (where b.subject=v_test),0)
  from private.api_request_buckets b
  where b.kind='unit' and b.subject in (v_live,v_test)
    and b.bucket_started >= (v_month at time zone 'America/Sao_Paulo')
    and b.bucket_started < ((v_month+interval '1 month') at time zone 'America/Sao_Paulo');
end;
$$;

revoke all on function public.get_store_api_monthly_usage(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_store_api_monthly_usage(uuid) to authenticated;
notify pgrst,'reload schema';
