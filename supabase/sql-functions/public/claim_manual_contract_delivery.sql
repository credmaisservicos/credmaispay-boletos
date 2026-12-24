CREATE OR REPLACE FUNCTION public.claim_manual_contract_delivery(p_sale_id uuid) RETURNS TABLE(delivery_id uuid, delivery_token uuid, payload jsonb)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare r record; d public.operational_deliveries; v_cycle integer;
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  select k.sale_id, s.store_id into r from public.sale_contracts k join public.sales s on s.id = k.sale_id
    where k.sale_id = p_sale_id and k.status = 'pending' and s.status = 'active' for update of k;
  if not found then return; end if;
  select count(*)::integer + 1 into v_cycle from public.contract_reminders where sale_id = p_sale_id;
  if v_cycle > 3 or exists(select 1 from public.contract_reminders where sale_id = p_sale_id and sent_at > now() - interval '1 hour')
    or exists(select 1 from public.operational_deliveries where kind = 'contract' and reference_id = p_sale_id and status in ('reserved','sending','unknown')) then return; end if;
  d := private.reserve_operational_delivery('contract', 'contract:' || p_sale_id || ':' || v_cycle, p_sale_id, r.store_id, null, null, v_cycle);
  if d.id is null then return; end if;
  delivery_id := d.id; delivery_token := d.claim_token;
  select jsonb_build_object('sale_id', s.id, 'name', c.full_name,
    'phone', case when exists(select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel in ('whatsapp','all')) then null else c.phone end,
    'email', case when exists(select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel in ('email','all')) then null else c.email end,
    'store_name', st.name, 'protocol', a.protocol)
  into payload from public.sales s join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id join public.stores st on st.id = s.store_id where s.id = p_sale_id;
  insert into public.audit_events(actor_id,event_type,details) values((select auth.uid()),'delivery.contract_requested',
    jsonb_build_object('delivery_id',d.id,'sale_id',p_sale_id));
  return next;
end; $$;
