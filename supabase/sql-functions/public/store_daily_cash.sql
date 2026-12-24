CREATE OR REPLACE FUNCTION public.store_daily_cash(p_store_id uuid, p_day date) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_scope uuid:=private.summary_store_scope(p_store_id);
  v_from timestamptz:=p_day::timestamp at time zone 'America/Sao_Paulo';
  v_to timestamptz:=(p_day+1)::timestamp at time zone 'America/Sao_Paulo';
  v_result jsonb;
begin
  if v_scope is null or p_day is null then raise exception 'store and day required' using errcode='22023'; end if;
  if not (select private.is_operator()) and not (select private.store_can('caixa_ler')) then raise exception 'access denied' using errcode='42501'; end if;
  select jsonb_build_object(
    'day',p_day,
    'sales',(select jsonb_build_object('count',count(*),'amount_cents',coalesce(sum(s.sale_amount_cents),0),'entry_cents',coalesce(sum(s.entry_cents),0))
      from public.sales s where s.store_id=v_scope and s.status<>'cancelled' and s.created_at>=v_from and s.created_at<v_to),
    'entries',(select coalesce(jsonb_agg(jsonb_build_object('method',x.method,'count',x.n,'amount_cents',x.cents)),'[]'::jsonb)
      from (select coalesce(s.entry_paid_method,'other') method,count(*) n,sum(s.entry_cents) cents from public.sales s
        where s.store_id=v_scope and s.entry_status='paid' and s.entry_paid_at>=v_from and s.entry_paid_at<v_to group by 1) x),
    'installments',(select coalesce(jsonb_agg(jsonb_build_object('method',x.method,'count',x.n,'amount_cents',x.cents)),'[]'::jsonb)
      from (select coalesce(i.paid_method,'other') method,count(*) n,sum(coalesce(i.paid_amount_cents,i.amount_cents)) cents from public.installments i
        where i.store_id=v_scope and i.status='paid' and i.paid_at>=v_from and i.paid_at<v_to group by 1) x),
    'agreement_installments',(select jsonb_build_object('count',count(*),'amount_cents',coalesce(sum(coalesce(a.paid_amount_cents,a.amount_cents)),0))
      from public.agreement_installments a where a.store_id=v_scope and a.status='paid' and a.paid_at>=v_from and a.paid_at<v_to),
    'retail_sales',(select jsonb_build_object(
      'count',count(*),'amount_cents',coalesce(sum(r.total_cents),0),
      'methods',(select coalesce(jsonb_agg(jsonb_build_object('method',m.payment_method,'count',m.n,'amount_cents',m.cents) order by m.payment_method),'[]'::jsonb)
        from (select payment_method,count(*) n,sum(total_cents) cents from public.store_retail_sales
          where store_id=v_scope and paid_at>=v_from and paid_at<v_to group by payment_method) m)
      ) from public.store_retail_sales r where r.store_id=v_scope and r.paid_at>=v_from and r.paid_at<v_to),
    'cancellations',(select jsonb_build_object('count',count(*),'amount_cents',coalesce(sum(s.sale_amount_cents),0)) from public.sales s
      where s.store_id=v_scope and s.status='cancelled' and exists(select 1 from public.audit_events e where e.store_id=v_scope
        and e.event_type='sale.cancelled' and e.created_at>=v_from and e.created_at<v_to and e.details->>'sale_id'=s.id::text)),
    'payouts_created',(select jsonb_build_object('count',count(*),'amount_cents',coalesce(sum(p.amount_cents),0)) from public.store_payouts p
      where p.store_id=v_scope and p.status<>'cancelled' and p.created_at>=v_from and p.created_at<v_to),
    'payouts_completed',(select jsonb_build_object('count',count(*),'amount_cents',coalesce(sum(p.amount_cents),0)) from public.store_payouts p
      where p.store_id=v_scope and p.status='completed' and p.completed_at>=v_from and p.completed_at<v_to),
    'sellers',(select coalesce(jsonb_agg(jsonb_build_object('name',x.name,'count',x.n,'amount_cents',x.cents) order by x.cents desc),'[]'::jsonb)
      from (select coalesce(m.display_name,u.email::text,'Sem vendedor') name,count(*) n,sum(s.sale_amount_cents) cents
        from public.sales s join public.applications ap on ap.id=s.application_id
        left join public.user_memberships m on m.user_id=ap.created_by and m.store_id=v_scope left join auth.users u on u.id=ap.created_by
        where s.store_id=v_scope and s.status<>'cancelled' and s.created_at>=v_from and s.created_at<v_to group by ap.created_by,1) x)
  ) into v_result;
  if not ((select private.is_operator()) or (select private.store_can('repasses_ler'))) then
    v_result := v_result - 'payouts_created' - 'payouts_completed';
  end if;
  return v_result;
end; $$;
