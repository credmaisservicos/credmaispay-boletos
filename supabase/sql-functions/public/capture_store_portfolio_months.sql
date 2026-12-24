CREATE OR REPLACE FUNCTION public.capture_store_portfolio_months() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_now timestamptz:=now();
  v_date date:=(v_now at time zone 'America/Sao_Paulo')::date;
  v_month date:=date_trunc('month',v_date::timestamp)::date;
  v_batch uuid[];
  v_count integer;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'portfolio worker required' using errcode='42501'; end if;
  select array_agg(p.id order by p.id) into v_batch from (
    select s.id from public.stores s where s.active and not exists(
      select 1 from private.store_portfolio_snapshots h where h.store_id=s.id and h.month_start=v_month)
    order by s.id limit 200 for update of s skip locked
  ) p;
  if v_batch is null then return 0; end if;
  insert into private.store_portfolio_snapshots(store_id,month_start,captured_at,open_cents,overdue_cents,late_customers)
  select p.store_id,v_month,v_now,p.open_cents,p.overdue_cents,p.late_customers from private.store_portfolio_positions(v_batch,v_date) p
  on conflict(store_id,month_start) do nothing;
  get diagnostics v_count=row_count;
  return v_count;
end;
$$;
