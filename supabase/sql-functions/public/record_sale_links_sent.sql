CREATE OR REPLACE FUNCTION public.record_sale_links_sent(p_sale_id uuid, p_channels text[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_sale public.sales;
begin
  if not (select private.can_see_sale(p_sale_id)) then raise exception 'access denied' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id;
  if not found or v_sale.store_id is distinct from (select private.current_store_id()) or not (select private.store_can('propostas_aceite')) then
    raise exception 'store access required' using errcode = '42501';
  end if;
  if v_sale.status <> 'active' then raise exception 'sale is not active' using errcode = '22023'; end if;
  if (select count(*) from public.audit_events e where e.application_id = v_sale.application_id and e.event_type = 'sale.links_sent'
      and e.created_at > now() - interval '10 minutes') >= 3 then
    raise exception 'limite_envio' using errcode = 'P0001';
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'sale.links_sent',
    jsonb_build_object('sale_id', v_sale.id, 'channels', coalesce(to_jsonb(p_channels), '[]'::jsonb)));
end;
$$;
