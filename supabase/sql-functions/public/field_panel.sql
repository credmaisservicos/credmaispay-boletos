CREATE OR REPLACE FUNCTION public.field_panel() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_me public.field_agents;
  v_team uuid[];
  v_month timestamptz := date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select * into v_me from public.field_agents where user_id = (select private.current_field_agent());
  if not found then raise exception 'field agent required' using errcode = '42501'; end if;
  v_team := array(select v_me.user_id union select user_id from public.field_agents where coordinator_id = v_me.user_id);
  return jsonb_build_object(
    'me', jsonb_build_object('name', v_me.full_name, 'kind', v_me.kind, 'rate_bps', v_me.commission_rate_bps, 'override_bps', v_me.override_rate_bps, 'seller_rate_bps', v_me.seller_rate_bps),
    'team', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.user_id, 'name', a.full_name, 'phone', a.phone, 'active', a.active, 'rate_bps', a.commission_rate_bps,
        'forms_month', (select count(*) from public.pre_applications p where p.field_agent_id = a.user_id and p.created_at >= v_month and private.field_native_module_access(p.id,null,p.field_agent_id)),
        'sales_month', (select count(*) from public.sales s join public.applications ap on ap.id = s.application_id where ap.field_agent_id = a.user_id and s.created_at >= v_month and s.status <> 'cancelled' and private.field_native_module_access(null,ap.id,ap.field_agent_id)),
        'sales_month_cents', (select coalesce(sum(s.sale_amount_cents), 0) from public.sales s join public.applications ap on ap.id = s.application_id where ap.field_agent_id = a.user_id and s.created_at >= v_month and s.status <> 'cancelled' and private.field_native_module_access(null,ap.id,ap.field_agent_id))
      ) order by a.full_name) from public.field_agents a where a.coordinator_id = v_me.user_id), '[]'::jsonb),
    'forms', coalesce((select jsonb_agg(f order by f ->> 'created_at' desc) from (
      select jsonb_build_object(
        'id', p.id, 'created_at', p.created_at, 'name', p.full_name, 'store', st.name, 'agent', a.full_name,
        'amount_cents', p.amount_cents, 'pre_status', p.status,
        'application_status', ap.status, 'sale_cents', sa.sale_amount_cents, 'sale_status', sa.status) as f
      from public.pre_applications p
      join public.stores st on st.id = p.store_id
      join public.field_agents a on a.user_id = p.field_agent_id
      left join lateral (
        select x.id, x.status from public.applications x join public.customers c on c.id = x.customer_id
        where x.field_agent_id = p.field_agent_id and x.store_id = p.store_id and c.cpf = p.cpf and x.created_at >= p.created_at and private.field_native_module_access(null,x.id,x.field_agent_id)
        order by x.created_at limit 1) ap on true
      left join public.sales sa on sa.application_id = ap.id
      where private.field_native_module_access(p.id,null,p.field_agent_id)
      order by p.created_at desc limit 100) q), '[]'::jsonb),
    'commission', jsonb_build_object(
      'pending_cents', (select coalesce(sum(amount_cents), 0) from public.field_commissions where agent_id = v_me.user_id and status = 'pending'),
      'month_cents', (select coalesce(sum(amount_cents), 0) from public.field_commissions where agent_id = v_me.user_id and status <> 'cancelled' and created_at >= v_month),
      'paid_cents', (select coalesce(sum(amount_cents), 0) from public.field_commissions where agent_id = v_me.user_id and status = 'paid')),
    'late', coalesce((select jsonb_agg(l order by (l ->> 'days')::int desc) from (
      select jsonb_build_object('customer', c.full_name, 'phone', c.phone, 'store', st.name, 'agent', a.full_name,
        'days', v_today - min(i.due_on), 'count', count(*), 'amount_cents', sum(i.amount_cents)) as l
      from public.installments i
      join public.sales s on s.id = i.sale_id and s.status = 'active'
      join public.applications ap on ap.id = s.application_id and private.field_native_module_access(null,ap.id,ap.field_agent_id)
      join public.customers c on c.id = ap.customer_id
      join public.stores st on st.id = s.store_id
      join public.field_agents a on a.user_id = ap.field_agent_id
      where i.status in ('issued', 'sent', 'overdue') and i.due_on < v_today
      group by c.id, c.full_name, c.phone, st.name, a.full_name
      limit 200) q), '[]'::jsonb)
  );
end; $$;
