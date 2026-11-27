create function public.store_finance_period(p_from date,p_to date)
returns table(period text,starts_on date,ends_on date,retail_cents bigint,payout_cents bigint,paid_cents bigint,sales_cents bigint)
language plpgsql stable security definer set search_path='' as $$
declare
  v_store uuid:=(select private.current_store_id());
  v_can_read_payouts boolean:=(select private.store_can('repasses_ler'));
  v_days integer;
begin
  if v_store is null or not (select private.store_can('caixa_ler')) then
    raise exception 'store cash access required' using errcode='42501';
  end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_from>p_to
    or p_from<date '0001-01-01' or p_to>(now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'invalid financial period' using errcode='22023';
  end if;
  v_days:=p_to-p_from+1;
  if p_from-v_days<date '0001-01-01' then raise exception 'invalid previous financial period' using errcode='22023'; end if;

  return query
  with periods(label,first_day,last_day) as (
    values ('current'::text,p_from,p_to),('previous'::text,p_from-v_days,p_from-1)
  ), limits as (
    select p.*,p.first_day::timestamp at time zone 'America/Sao_Paulo' as opened,
      (p.last_day+1)::timestamp at time zone 'America/Sao_Paulo' as closed
    from periods p
  )
  select w.label,w.first_day,w.last_day,
    coalesce((select sum(r.total_cents) from public.store_retail_sales r where r.store_id=v_store
      and r.paid_at>=w.opened and r.paid_at<w.closed),0)::bigint,
    case when v_can_read_payouts then coalesce((select sum(p.amount_cents) from public.store_payouts p
      where p.store_id=v_store and p.status='completed' and p.completed_at>=w.opened and p.completed_at<w.closed),0)::bigint end,
    (coalesce((select sum(s.entry_cents) from public.sales s where s.store_id=v_store and s.entry_status='paid'
        and s.entry_paid_at>=w.opened and s.entry_paid_at<w.closed),0)
      +coalesce((select sum(coalesce(i.paid_amount_cents,i.amount_cents)) from public.installments i
        where i.store_id=v_store and i.status='paid' and i.paid_at>=w.opened and i.paid_at<w.closed),0)
      +coalesce((select sum(coalesce(a.paid_amount_cents,a.amount_cents)) from public.agreement_installments a
        where a.store_id=v_store and a.status='paid' and a.paid_at>=w.opened and a.paid_at<w.closed),0))::bigint,
    coalesce((select sum(s.sale_amount_cents) from public.sales s where s.store_id=v_store and s.status<>'cancelled'
      and s.created_at>=w.opened and s.created_at<w.closed),0)::bigint
  from limits w;
end;
$$;

revoke all on function public.store_finance_period(date,date) from public,anon,authenticated,service_role;
grant execute on function public.store_finance_period(date,date) to authenticated;
notify pgrst,'reload schema';
