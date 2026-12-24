CREATE OR REPLACE FUNCTION public.field_commission_statement(p_month date, p_page integer DEFAULT 1, p_status text DEFAULT ''::text, p_agent uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_me uuid:=private.current_field_agent();v_start timestamptz;v_end timestamptz;v jsonb;
begin
 if v_me is null then raise exception 'field agent required' using errcode='42501';end if;
 if p_month is null or not isfinite(p_month) or extract(day from p_month)<>1 or p_month not between '2020-01-01' and '2099-12-01'
 or p_page is null or p_page not between 1 and 1000000 or p_status is null or p_status not in('','pending','paid','cancelled') then raise exception 'invalid statement filters' using errcode='22023';end if;
 if p_agent is not null and not private.field_can_see(p_agent) then raise exception 'agent unavailable' using errcode='42501';end if;
 v_start:=p_month::timestamp at time zone 'America/Sao_Paulo';v_end:=(p_month+interval '1 month') at time zone 'America/Sao_Paulo';
 with visible as materialized (
  select c.id,c.sale_id,c.agent_id,a.full_name agent_name,c.kind,c.base_cents,c.rate_bps,c.amount_cents,c.status,c.created_at,c.paid_at,c.recovery_status,
    d.payable_at,coalesce(d.payable_at<=now(),false) payable_now
  from public.field_commissions c join public.field_agents a on a.user_id=c.agent_id
  left join lateral (select private.field_commission_payable_at(c.sale_id) payable_at where c.status='pending' offset 0) d on true
  where private.field_can_see(c.agent_id) and (p_agent is null or c.agent_id=p_agent)
   and c.created_at>=v_start and c.created_at<v_end and (p_status='' or c.status=p_status)
 ), page as(select * from visible order by created_at desc,id desc limit 25 offset (p_page-1)*25)
 select jsonb_build_object('count',(select count(*) from visible),
  'pending_cents',(select coalesce(sum(amount_cents),0) from visible where status='pending'),
  'paid_cents',(select coalesce(sum(amount_cents),0) from visible where status='paid'),
  'recovered_cents',(select coalesce(sum(amount_cents),0) from visible where recovery_status='recovered'),
  'cancelled_cents',(select coalesce(sum(amount_cents),0) from visible where status='cancelled'),
  'items',coalesce((select jsonb_agg(to_jsonb(p) order by created_at desc,id desc) from page p),'[]'::jsonb),
  'agents',(select coalesce(jsonb_agg(jsonb_build_object('id',a.user_id,'name',a.full_name) order by a.full_name,a.user_id),'[]'::jsonb) from public.field_agents a where private.field_can_see(a.user_id))) into v;
 return v;
end$$;
