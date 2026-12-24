CREATE OR REPLACE FUNCTION public.capture_operator_portfolio_months() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_now timestamptz:=now();
  v_date date:=(v_now at time zone 'America/Sao_Paulo')::date;
  v_month date:=date_trunc('month',v_date::timestamp)::date;
  v_count integer;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'portfolio worker required' using errcode='42501'; end if;
  with candidates as materialized (
    select s.id,s.segment from public.stores s where s.active and not exists(
      select 1 from private.operator_roll_snapshots h where h.store_id=s.id and h.month_start=v_month)
    order by s.id limit 50
  ), captured as (
    insert into private.operator_roll_snapshots(store_id,month_start,captured_at,segment)
    select c.id,v_month,v_now,c.segment from candidates c on conflict(store_id,month_start) do nothing returning store_id
  ), observed as (
    insert into private.operator_roll_items(store_id,month_start,item_kind,item_id,bucket,amount_cents)
    select i.store_id,v_month,i.item_kind,i.item_id,private.operator_portfolio_bucket(v_date-i.due_on),i.amount_cents
    from private.operator_portfolio_items(array(select store_id from captured)) i
  ) select count(*) into v_count from captured;
  return v_count;
end;
$$;
