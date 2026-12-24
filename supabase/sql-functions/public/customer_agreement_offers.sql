CREATE OR REPLACE FUNCTION public.customer_agreement_offers(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return coalesce((
    select jsonb_agg((x.q - 'installment_ids' - 'store_id' - 'application_id')
      || jsonb_build_object('requested', exists (select 1 from public.agreement_proposals p where p.sale_id = s.id and p.origin = 'customer' and p.status = 'accepted'))
      order by s.created_at)
    from public.sales s
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    cross join lateral (select private.agreement_offer_quote(s.id) as q) x
    where c.cpf = v_cpf and s.status = 'active' and x.q is not null
      and not exists (select 1 from public.agreement_proposals p where p.sale_id = s.id and p.status = 'pending' and p.expires_at > now())
  ), '[]'::jsonb);
end;
$$;
