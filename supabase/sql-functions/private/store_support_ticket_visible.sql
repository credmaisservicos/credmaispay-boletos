CREATE OR REPLACE FUNCTION private.store_support_ticket_visible(p_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from public.support_tickets t
    where t.id = p_id and t.store_id = (select private.current_store_id())
      and (select private.store_can('suporte_ler'))
      and (t.application_id is null or ((select private.store_can('propostas_ler')) and (select private.can_see_application(t.application_id))))
      and (t.payout_id is null or (select private.store_can('repasses_ler')))
      and (t.fee_id is null or (select private.store_can('mensalidade_ler'))))
$$;
