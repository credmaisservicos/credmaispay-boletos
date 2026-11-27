create table private.operator_provision_versions (
  version bigint generated always as identity primary key,
  rates_bps integer[] not null check(array_ndims(rates_bps)=1 and array_lower(rates_bps,1)=1 and cardinality(rates_bps)=5
    and array_position(rates_bps,null) is null and 0<=all(rates_bps) and 10000>=all(rates_bps)),
  changed_at timestamptz not null default clock_timestamp(),
  changed_by uuid references auth.users(id)
);
alter table private.operator_provision_versions enable row level security;
create policy operator_provision_versions_read on private.operator_provision_versions for select to authenticated using ((select private.is_operator()));
revoke all on private.operator_provision_versions from public,anon,authenticated,service_role;
insert into private.operator_provision_versions(rates_bps) values(array[300,1000,3000,5000,10000]);

create function private.operator_portfolio_bucket(p_days_late integer)
returns integer language sql immutable strict set search_path='' as $$
  select case when p_days_late<=0 then 0 when p_days_late<=30 then 1 when p_days_late<=60 then 2
    when p_days_late<=90 then 3 when p_days_late<=180 then 4 else 5 end;
$$;

create function private.operator_portfolio_items(p_stores uuid[])
returns table(store_id uuid,item_id uuid,item_kind text,amount_cents bigint,due_on date)
language sql stable set search_path='' as $$
  select i.store_id,i.id,'installment'::text,i.amount_cents,i.due_on from public.installments i
  join public.sales s on s.id=i.sale_id and s.store_id=i.store_id
  where i.store_id=any(p_stores) and s.status='active' and i.status not in ('paid','cancelled') and i.agreement_id is null and i.written_off_at is null
  union all
  select i.store_id,i.id,'agreement',i.amount_cents,i.due_on from public.agreement_installments i
  join public.agreements a on a.id=i.agreement_id and a.store_id=i.store_id
  join public.sales s on s.id=a.sale_id and s.store_id=a.store_id
  where i.store_id=any(p_stores) and s.status='active' and a.status='active' and i.status='open';
$$;

create function public.operator_portfolio_report(p_store_id uuid,p_segment text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_policy private.operator_provision_versions;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode='42501'; end if;
  if p_segment is not null and p_segment !~ '^[a-z0-9_-]{1,40}$' then raise exception 'invalid portfolio segment' using errcode='22023'; end if;
  select * into strict v_policy from private.operator_provision_versions order by version desc limit 1;
  return (
    with stores as materialized (
      select id,name from public.stores s where (p_store_id is null or s.id=p_store_id) and (p_segment is null or s.segment=p_segment)
    ), items as materialized (
      select x.store_id,x.amount_cents,private.operator_portfolio_bucket(v_today-x.due_on) bucket
      from private.operator_portfolio_items(array(select id from stores)) x
    ), aging as (
      select st.id store_id,st.name store_name,coalesce(sum(i.amount_cents) filter(where i.bucket=0),0) current_cents,
        coalesce(sum(i.amount_cents) filter(where i.bucket=1),0) d1_30_cents,coalesce(sum(i.amount_cents) filter(where i.bucket=2),0) d31_60_cents,
        coalesce(sum(i.amount_cents) filter(where i.bucket=3),0) d61_90_cents,coalesce(sum(i.amount_cents) filter(where i.bucket>=4),0) d90_plus_cents,
        count(*) filter(where i.bucket>0) overdue_count
      from stores st left join items i on i.store_id=st.id group by st.id,st.name
    ), amounts as (
      select b.bucket,count(i.bucket) item_count,coalesce(sum(i.amount_cents),0) amount_cents from generate_series(1,5) b(bucket)
      left join items i on i.bucket=b.bucket group by b.bucket
    ), buckets as (
      select a.*,v_policy.rates_bps[a.bucket] rate_bps,round(a.amount_cents*v_policy.rates_bps[a.bucket]/10000)::bigint provision_cents from amounts a
    ) select jsonb_build_object('as_of',v_today,'policy',to_jsonb(v_policy)-'changed_by',
      'aging',coalesce((select jsonb_agg(to_jsonb(a) order by a.store_name,a.store_id) from aging a),'[]'::jsonb),
      'buckets',(select jsonb_agg(to_jsonb(b) order by b.bucket) from buckets b),
      'history',(select jsonb_agg(to_jsonb(h)-'changed_by' order by h.version desc) from private.operator_provision_versions h))
  );
end;
$$;

create function public.configure_operator_provision(p_expected_version bigint,p_rates integer[])
returns text language plpgsql security definer set search_path='' as $$
declare
  v_current private.operator_provision_versions;
  v_next bigint;
begin
  perform private.require_settings_confirmation();
  if p_expected_version is null or p_expected_version<1 or p_rates is null or array_ndims(p_rates)<>1 or array_lower(p_rates,1)<>1
    or cardinality(p_rates)<>5 or array_position(p_rates,null) is not null or not (0<=all(p_rates) and 10000>=all(p_rates)) then
    raise exception 'invalid provision assumptions' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('operator-provision-policy',0));
  select * into strict v_current from private.operator_provision_versions order by version desc limit 1;
  if p_rates=v_current.rates_bps then return 'unchanged'; end if;
  if p_expected_version<>v_current.version then return 'changed'; end if;
  insert into private.operator_provision_versions(rates_bps,changed_by) values(p_rates,(select auth.uid())) returning version into v_next;
  insert into public.audit_events(actor_id,event_type,details) values((select auth.uid()),'operator_provision.configured',
    jsonb_build_object('version',v_next,'before',v_current.rates_bps,'after',p_rates));
  return 'saved';
end;
$$;

revoke all on function private.operator_portfolio_bucket(integer),private.operator_portfolio_items(uuid[]),
  public.operator_portfolio_report(uuid,text),public.configure_operator_provision(bigint,integer[]) from public,anon,authenticated,service_role;
grant execute on function public.operator_portfolio_report(uuid,text),public.configure_operator_provision(bigint,integer[]) to authenticated;
notify pgrst,'reload schema';
