CREATE OR REPLACE FUNCTION public.store_aftersales_page(p_page integer DEFAULT 1, p_query text DEFAULT ''::text, p_stage text DEFAULT ''::text, p_from date DEFAULT NULL::date, p_until date DEFAULT NULL::date, p_id uuid DEFAULT NULL::uuid, p_page_size integer DEFAULT 20) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select public.store_aftersales_page('','',p_page,p_query,p_stage,p_from,p_until,p_id,p_page_size);
$$;

CREATE OR REPLACE FUNCTION public.store_aftersales_page(p_aftersale text, p_deadline text, p_page integer DEFAULT 1, p_query text DEFAULT ''::text, p_stage text DEFAULT ''::text, p_from date DEFAULT NULL::date, p_until date DEFAULT NULL::date, p_id uuid DEFAULT NULL::uuid, p_page_size integer DEFAULT 20) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare
  v_store uuid := private.current_store_id();
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_result jsonb;
begin
  if auth.uid() is null or v_store is null or not coalesce(private.store_can('pos_venda_ler'),false)
    or not exists(select 1 from public.stores where id=v_store and active) or public.store_billing_block(v_store) then
    raise exception 'store selling access required' using errcode='42501';
  end if;
  if p_page is null or p_page not between 1 and 1000000 or p_page_size is null or p_page_size not between 1 and 5001
    or p_query is null or length(p_query)>80 or p_stage is null or p_stage not in('','active','paid','cancelled')
    or p_aftersale is null or p_aftersale not in('','no_event','sent_to_lab','ready_for_pickup','picked_up',
      'delivery_scheduled','delivered','exchange_requested','return_requested','in_review','resolved')
    or p_deadline is null or p_deadline not in('','none','late','today','upcoming')
    or (p_from is not null and not isfinite(p_from)) or (p_until is not null and not isfinite(p_until))
    or (p_from is not null and p_until is not null and p_until<p_from) then
    raise exception 'invalid aftersales filters' using errcode='22023';
  end if;
  with visible as not materialized (
    select s.id,s.application_id,s.sale_amount_cents::text sale_amount_cents,s.status,s.created_at,
      a.protocol,a.sale_description description,a.customer_id,c.full_name customer_name,e.kind aftersale_kind,e.scheduled_on,
      case when e.kind in ('picked_up','delivered','resolved') then 'closed'
        when e.scheduled_on is null then 'none' when e.scheduled_on<v_today then 'late'
        when e.scheduled_on=v_today then 'today' else 'upcoming' end deadline_state
    from public.sales s join public.applications a on a.id=s.application_id and a.store_id=v_store
    join public.customers c on c.id=a.customer_id and c.store_id=v_store
    left join lateral(select kind,scheduled_on from public.store_aftersale_events
      where store_id=v_store and sale_id=s.id order by created_at desc,id desc limit 1)e on true
    where s.store_id=v_store
  ), filtered as materialized (
    select * from visible v where (p_query='' or v.description ilike '%'||p_query||'%' or v.protocol ilike '%'||p_query||'%' or v.customer_name ilike '%'||p_query||'%')
      and (p_stage='' or v.status=p_stage) and (p_aftersale='' or coalesce(v.aftersale_kind,'no_event')=p_aftersale)
      and (p_deadline='' or v.deadline_state=p_deadline)
      and (p_from is null or v.created_at>=p_from::timestamp at time zone 'America/Sao_Paulo')
      and (p_until is null or v.created_at<(p_until+1)::timestamp at time zone 'America/Sao_Paulo')
  ), page as (
    select * from filtered order by created_at desc,id desc limit p_page_size offset (p_page::bigint-1)*p_page_size
  ) select jsonb_build_object('total',(select count(*) from filtered),
    'items',coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc,p.id desc) from page p),'[]'::jsonb),
    'focused',(select to_jsonb(v) from visible v where v.id=p_id)) into v_result;
  return v_result;
end;
$$;
