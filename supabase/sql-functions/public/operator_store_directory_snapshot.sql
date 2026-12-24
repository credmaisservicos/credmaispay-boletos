CREATE OR REPLACE FUNCTION public.operator_store_directory_snapshot(p_since date) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare
  v_since timestamptz:=p_since::timestamp at time zone 'America/Sao_Paulo';
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode='42501'; end if;

  return (
    with sold as (
      select s.store_id,sum(s.sale_amount_cents)::bigint as cents from public.sales s
      where s.created_at>=v_since group by s.store_id
    ), balances as (
      select i.store_id,sum(i.amount_cents)::bigint as open_cents,
        (sum(i.amount_cents) filter(where i.due_on<v_today))::bigint as overdue_cents
      from public.installments i where i.status not in ('paid','cancelled') group by i.store_id
    ), applications as (
      select a.store_id,count(*) as n from public.applications a
      where a.status in ('submitted','in_review','needs_information') group by a.store_id
    ), metrics as (
      select st.id as store_id,coalesce(sold.cents,0) as sold_cents,coalesce(balances.open_cents,0) as open_cents,
        coalesce(balances.overdue_cents,0) as overdue_cents,coalesce(applications.n,0) as open_count,
        (st.active and bill.store_id is not null) as blocked
      from public.stores st
      left join sold on sold.store_id=st.id
      left join balances on balances.store_id=st.id
      left join applications on applications.store_id=st.id
      left join private.operator_blocked_store_ids() bill on bill.store_id=st.id
    )
    select coalesce(jsonb_agg(to_jsonb(m) order by m.store_id),'[]'::jsonb) from metrics m
  );
end;
$$;
