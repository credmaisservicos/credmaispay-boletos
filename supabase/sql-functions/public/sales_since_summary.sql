CREATE OR REPLACE FUNCTION public.sales_since_summary(p_since timestamp with time zone, p_store_id uuid DEFAULT NULL::uuid) RETURNS TABLE(sale_count bigint, amount_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_scope uuid := private.summary_store_scope(p_store_id);
  v_all boolean := (select private.is_operator()) or (select private.store_sees_all());
begin
  if not (select private.is_operator()) and not (select private.store_can('propostas_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  return query select count(*)::bigint, coalesce(sum(s.sale_amount_cents), 0)::bigint
    from public.sales s
    where s.created_at >= p_since and s.status <> 'cancelled' and (v_scope is null or s.store_id = v_scope)
      and (case when v_all then true else private.can_see_application(s.application_id) end);
end;
$$;
