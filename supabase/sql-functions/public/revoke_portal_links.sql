CREATE OR REPLACE FUNCTION public.revoke_portal_links(p_sale_id uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_sale public.sales;
  v_count integer;
begin
  if not (select private.is_operator()) and not (select private.store_can('propostas_aceite')) then raise exception 'access denied' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
  if not (select private.can_see_sale(p_sale_id)) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  update public.customer_portal_links set revoked_at = now() where sale_id = v_sale.id and revoked_at is null;
  get diagnostics v_count = row_count;
  if v_count > 0 then
    insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'portal.link_revoked', jsonb_build_object('sale_id', v_sale.id));
  end if;
  return v_count;
end;
$$;
