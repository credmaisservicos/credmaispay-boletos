CREATE OR REPLACE FUNCTION public.claim_promise_deliveries(p_limit integer DEFAULT 50, p_pix boolean DEFAULT false) RETURNS TABLE(delivery_id uuid, delivery_token uuid, payload jsonb)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date; r record; d public.operational_deliveries; v_cpf text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if not private.automatic_collection_open(now()) then return; end if;
  for r in
    select cc.id, cc.sale_id, s.store_id from public.collection_contacts cc join public.sales s on s.id = cc.sale_id
    where cc.outcome = 'promised' and cc.promise_status = 'open' and cc.promised_on = v_today
      and cc.promise_reminded_at is null and s.status = 'active'
      and not exists (select 1 from public.collection_contacts n where n.sale_id = cc.sale_id and n.created_at > cc.created_at)
      and exists (select 1 from public.installments i where i.sale_id = cc.sale_id and i.status not in ('paid','cancelled') and i.agreement_id is null and i.due_on <= v_today)
      and private.operational_delivery_due('promise:' || cc.id)
    order by cc.created_at, cc.id limit least(greatest(coalesce(p_limit,50),1),200) for update of cc skip locked
  loop
    d := private.reserve_operational_delivery('promise', 'promise:' || r.id, r.id, r.store_id);
    if d.id is null then continue; end if;
    select c.cpf into v_cpf from public.sales s join public.applications a on a.id = s.application_id
      join public.customers c on c.id = a.customer_id where s.id = r.sale_id;
    -- Contact recovery takes the same lock before invalidating links and replacing contacts.
    perform pg_advisory_xact_lock(hashtextextended(v_cpf,0));
    delivery_id := d.id; delivery_token := d.claim_token;
    select jsonb_build_object('contact_id', r.id, 'sale_id', r.sale_id, 'customer_name', c.full_name,
      'phone', case when exists(select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel in ('whatsapp','all')) then null else c.phone end,
      'email', case when exists(select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel in ('email','all')) then null else c.email end,
      'protocol', a.protocol, 'open_cents', (select coalesce(sum(i.amount_cents + case when i.due_on < v_today then private.late_charges_cents(i.sale_id, i.amount_cents,i.due_on,v_today) else 0 end),0)
        from public.installments i where i.sale_id = r.sale_id and i.status not in ('paid','cancelled') and i.agreement_id is null and i.due_on <= v_today),
      'pay_token', case when coalesce(p_pix,false) then private.issue_payment_link(r.sale_id,'promise') end)
    into payload from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where s.id = r.sale_id;
    return next;
  end loop;
end; $$;
