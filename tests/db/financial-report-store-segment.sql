insert into auth.users(id,email) values ('99000000-0000-4000-8000-000000000071','financial-report-filter@qa.invalid');
insert into public.user_memberships(user_id,role,operator_role) values ('99000000-0000-4000-8000-000000000071','operator','finance');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"99000000-0000-4000-8000-000000000071","role":"authenticated","aal":"aal2"}',true);
do $$
declare
  v_from date := date_trunc('month',(now() at time zone 'America/Sao_Paulo')::date)::date;
  v_to date := (now() at time zone 'America/Sao_Paulo')::date;
  v_all jsonb;
  v_null jsonb;
  v_filtered jsonb;
  v_store uuid;
  v_segment text;
begin
  select jsonb_agg(to_jsonb(r) order by r.month) into v_all from public.financial_report(v_from,v_to) r;
  select jsonb_agg(to_jsonb(r) order by r.month) into v_null from public.financial_report(v_from,v_to,null,null) r;
  if v_all is distinct from v_null then raise exception 'null filters changed the legacy financial report'; end if;
  select id,segment into v_store,v_segment from public.stores where segment is not null limit 1;
  if v_store is not null then
    select jsonb_agg(to_jsonb(r) order by r.month) into v_filtered from public.financial_report(v_from,v_to,v_store,null) r;
    if v_filtered is null then raise exception 'store filter removed the monthly result rows'; end if;
    select jsonb_agg(to_jsonb(r) order by r.month) into v_filtered from public.financial_report(v_from,v_to,null,v_segment) r;
    if v_filtered is null then raise exception 'segment filter removed the monthly result rows'; end if;
    select jsonb_agg(to_jsonb(r) order by r.month) into v_filtered from public.financial_report(v_from,v_to,v_store,v_segment) r;
    if v_filtered is null then raise exception 'combined filters removed the monthly result rows'; end if;
  end if;
end;
$$;
reset role;
select 'QA_FINANCIAL_REPORT_FILTERS_PASS';
