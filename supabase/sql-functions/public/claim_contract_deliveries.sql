CREATE OR REPLACE FUNCTION public.claim_contract_deliveries(p_limit integer DEFAULT 50) RETURNS TABLE(delivery_id uuid, delivery_token uuid, payload jsonb)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare r record; d public.operational_deliveries;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if not private.automatic_collection_open(now()) then return; end if;
  for r in
    select k.sale_id, s.store_id, (select count(*)::integer + 1 from public.contract_reminders cr where cr.sale_id = k.sale_id) as cycle
    from public.sale_contracts k join public.sales s on s.id = k.sale_id
    where k.status = 'pending' and s.status = 'active' and k.created_at < now() - interval '1 day'
      and (select count(*) from public.contract_reminders cr where cr.sale_id = k.sale_id) < 3
      and not exists(select 1 from public.contract_reminders cr where cr.sale_id = k.sale_id and cr.sent_at > now() - interval '2 days')
      and private.operational_delivery_due('contract:' || k.sale_id || ':' || (select count(*) + 1 from public.contract_reminders cr where cr.sale_id = k.sale_id))
    order by k.created_at, k.sale_id limit least(greatest(coalesce(p_limit,50),1),200) for update of k skip locked
  loop
    d := private.reserve_operational_delivery('contract', 'contract:' || r.sale_id || ':' || r.cycle, r.sale_id, r.store_id, null, null, r.cycle);
    if d.id is null then continue; end if;
    delivery_id := d.id; delivery_token := d.claim_token;
    select jsonb_build_object('sale_id', s.id, 'name', c.full_name,
      'phone', case when exists(select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel in ('whatsapp','all')) then null else c.phone end,
      'email', case when exists(select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel in ('email','all')) then null else c.email end,
      'store_name', st.name, 'protocol', a.protocol)
    into payload from public.sales s join public.applications a on a.id = s.application_id
      join public.customers c on c.id = a.customer_id join public.stores st on st.id = s.store_id where s.id = r.sale_id;
    return next;
  end loop;
end; $$;
