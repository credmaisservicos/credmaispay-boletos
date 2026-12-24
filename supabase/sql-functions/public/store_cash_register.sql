CREATE OR REPLACE FUNCTION public.store_cash_register(p_from date, p_to date, p_page integer, p_export boolean) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid:=private.store_module_access('caixa_ler');
  v_from timestamptz;
  v_to timestamptz;
  v_active jsonb;
begin
  if coalesce(public.store_billing_block(v_store),true) or (p_export and not (select private.store_can('financeiro_exportar'))) then
    raise exception 'cash register read access required' using errcode='42501';
  end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_from<date '0001-01-01' or p_from>p_to
    or p_to>(now() at time zone 'America/Sao_Paulo')::date or p_page is null or p_page not between 1 and 1000000 or p_export is null then
    raise exception 'invalid cash register period' using errcode='22023';
  end if;
  v_from:=p_from::timestamp at time zone 'America/Sao_Paulo';
  v_to:=(p_to+1)::timestamp at time zone 'America/Sao_Paulo';
  select jsonb_build_object('id',s.id,'opening_cents',s.opening_cents,'opened_at',s.opened_at,'sales_cents',b.sales_cents,
    'expected_cents',b.expected_cents,'revision',b.revision) into v_active from public.store_cash_sessions s
  cross join lateral private.store_cash_register_balance(v_store,s.id,s.opening_cents) b where s.store_id=v_store and s.closed_at is null;
  return (
    with ledger as materialized (
      select id,session_id,kind,happened_at,amount_cents,reason,expected_cents,difference_cents from public.store_cash_movements
        where store_id=v_store and happened_at>=v_from and happened_at<v_to
      union all
      select id,cash_session_id,'retail_sale',cash_recorded_at,total_cents,null,null,null from public.store_retail_sales
        where store_id=v_store and cash_session_id is not null and cash_recorded_at>=v_from and cash_recorded_at<v_to
    ), totals as (
      select count(*) n,case when p_export then 1 else least(p_page,greatest(1,(count(*)+49)/50)) end page from ledger
    ), chosen as (
      select * from ledger order by happened_at desc,id desc limit (case when p_export then null else 50 end)
        offset (select (page-1)*50 from totals)
    ) select jsonb_build_object('active',v_active,'count',t.n,'page',t.page,
      'rows',coalesce((select jsonb_agg(to_jsonb(c) order by c.happened_at desc,c.id desc) from chosen c),'[]'::jsonb)) from totals t
  );
end;
$$;
