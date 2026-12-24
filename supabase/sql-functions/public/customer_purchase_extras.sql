CREATE OR REPLACE FUNCTION public.customer_purchase_extras(p_token text, p_sale_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return (select jsonb_build_object(
      'store_address', concat_ws(', ', st.address_line, st.address_number, st.neighborhood, st.city || coalesce('/' || st.state, '')),
      'store_phone', coalesce(nullif(st.whatsapp, ''), st.phone),
      'delivered_on', d.delivered_on, 'scheduled_on', d.scheduled_on, 'warranty_months', d.warranty_months, 'product_serial', d.product_serial,
      'entry_paid_at', s.entry_paid_at, 'contract_accepted_at', (select k.accepted_at from public.sale_contracts k where k.sale_id = s.id))
    from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
    join public.stores st on st.id = s.store_id left join public.sale_deliveries d on d.sale_id = s.id
    where s.id = p_sale_id and c.cpf = v_cpf);
end; $$;
