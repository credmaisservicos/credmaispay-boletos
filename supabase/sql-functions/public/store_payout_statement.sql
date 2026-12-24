CREATE OR REPLACE FUNCTION public.store_payout_statement(p_page integer, p_query text, p_statuses text[], p_source text, p_from date, p_to date, p_basis text, p_late boolean) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
begin
  if p_page is null or p_page not between 1 and 1000000 then raise exception 'invalid payout page' using errcode='22023'; end if;
  return (
    with filtered as materialized (
      select * from private.store_payout_statement_rows(p_query,p_statuses,p_source,p_from,p_to,p_basis,p_late,false,now(),null,null)
    ), totals as (
      select count(*) as n,coalesce(sum(amount_cents),0) as cents,least(p_page,greatest(1,(count(*)+49)/50)) as page from filtered
    ), chosen as (
      select * from filtered order by created_at desc,id desc limit 50 offset (select (page-1)*50 from totals)
    ), customers as (
      select customer_id,coalesce(max(customer_name),'Cliente') as customer_name,(array_agg(application_id order by application_id))[1] as application_id,
        sum(amount_cents) as amount_cents,count(*) as payout_count
      from filtered group by customer_id order by amount_cents desc,customer_id nulls last limit 10
    ) select jsonb_build_object('count',t.n,'amount_cents',t.cents,'page',t.page,
      'rows',coalesce((select jsonb_agg(to_jsonb(c)-'customer_id' order by c.created_at desc,c.id desc) from chosen c),'[]'::jsonb),
      'by_customer',coalesce((select jsonb_agg(to_jsonb(c)-'customer_id' order by c.amount_cents desc,c.customer_id nulls last) from customers c),'[]'::jsonb))
    from totals t
  );
end;
$$;
