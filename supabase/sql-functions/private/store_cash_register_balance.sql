CREATE OR REPLACE FUNCTION private.store_cash_register_balance(p_store uuid, p_session uuid, p_opening bigint) RETURNS TABLE(sales_cents bigint, expected_cents bigint, revision bigint)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select s.cents,(p_opening+s.cents+m.net)::bigint,s.entries+m.entries
  from (select coalesce(sum(total_cents),0)::bigint as cents,count(*) entries from public.store_retail_sales
    where store_id=p_store and cash_session_id=p_session) s
  cross join (select coalesce(sum(case when kind='supply' then amount_cents else -amount_cents end),0)::bigint as net,count(*) entries
    from public.store_cash_movements where store_id=p_store and session_id=p_session and kind in ('supply','expense','withdrawal')) m;
$$;
