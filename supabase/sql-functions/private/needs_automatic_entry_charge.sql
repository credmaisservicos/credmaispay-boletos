CREATE OR REPLACE FUNCTION private.needs_automatic_entry_charge(p_sale_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.sales s
    join public.sale_contracts c on c.sale_id = s.id and c.status = 'accepted'
    where s.id = p_sale_id and s.status = 'active' and s.entry_status = 'pending' and s.entry_cents > 0
      and s.entry_charge_id is null and s.entry_pix_copy_paste is null
      and (s.entry_charge_method is null or s.entry_charge_method = 'customer_pix')
      and not exists (select 1 from public.customer_requests r where r.sale_id = s.id and r.kind = 'comprovante' and r.status = 'open')
      and not exists (select 1 from public.pix_automatic_authorizations a where a.sale_id = s.id and a.status in ('created', 'active'))
      and not exists (
        select 1 from public.asaas_operations o where o.target_reference = 'pix-auto-entry:' || s.id::text
          and o.kind = 'authorization' and o.state in ('creating', 'created', 'uncertain')
      )
      and not exists (
        select 1 from public.asaas_operations o where o.target_reference = 'entry:' || s.id::text and o.kind = 'charge'
          and ((o.state = 'closed' and o.remote_id is not null)
            or (o.state in ('creating', 'uncertain', 'created') and
              split_part(o.operation_key, ':', 1) <> 'entrada-' || s.id::text || '-customer_pix-inicial'))
      )
  );
$$;
