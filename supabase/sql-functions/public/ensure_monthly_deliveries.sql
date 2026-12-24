CREATE OR REPLACE FUNCTION public.ensure_monthly_deliveries(p_month date) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_count integer;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_month is null or extract(day from p_month) <> 1 then raise exception 'invalid report month'; end if;
  insert into public.operational_deliveries(kind,delivery_key,store_id,scope,report_month,status,attempts)
  select 'monthly','monthly:' || targets.scope || ':' || p_month,targets.store_id,targets.scope,p_month,'pending',0
  from (select s.id as store_id,'store:' || s.id as scope from public.stores s where s.active and s.slug not like 'loja-teste-qa-%'
    union all select null::uuid,'operator') targets
  where not exists(select 1 from public.monthly_reports_sent m where m.scope = targets.scope and m.month = p_month)
  on conflict(delivery_key) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end; $$;
