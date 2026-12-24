CREATE OR REPLACE FUNCTION public.release_entry_charge(p_sale_id uuid, p_charge_id text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_sale public.sales;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or v_sale.entry_status <> 'pending' or v_sale.entry_charge_id is distinct from p_charge_id then
    raise exception 'entry charge not releasable' using errcode = '22023';
  end if;
  update public.sales set entry_charge_expires_at = now() - interval '1 second', entry_pix_copy_paste = null where id = p_sale_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, null, 'entry.charge_replaced', jsonb_build_object('sale_id', v_sale.id, 'previous_method', v_sale.entry_charge_method));
end; $$;
