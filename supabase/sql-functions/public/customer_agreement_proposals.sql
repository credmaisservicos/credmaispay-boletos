CREATE OR REPLACE FUNCTION public.customer_agreement_proposals(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'sale_id', p.sale_id, 'protocol', a.protocol, 'product', a.sale_description,
      'entry_cents', p.entry_cents, 'installment_count', p.installment_count, 'part_cents', p.part_cents, 'total_cents', p.total_cents,
      'first_due_on', p.first_due_on, 'note', p.note, 'expires_at', p.expires_at) order by p.created_at desc)
    from public.agreement_proposals p join public.sales s on s.id = p.sale_id join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
    where c.cpf = v_cpf and p.status = 'pending' and p.expires_at > now()), '[]'::jsonb);
end; $$;
