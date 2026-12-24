CREATE OR REPLACE FUNCTION public.attach_entry_charge(p_sale_id uuid, p_charge_id text, p_copy_paste text, p_expires_at timestamp with time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_sale public.sales;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
  if v_sale.entry_status <> 'pending' then raise exception 'entry is not pending' using errcode = '22023'; end if;
  if v_sale.entry_charge_id is not null and v_sale.entry_charge_expires_at > now() then
    raise exception 'an entry charge is still active' using errcode = '22023';
  end if;
  if p_charge_id is null or length(p_charge_id) > 120 or p_copy_paste is null or length(p_copy_paste) > 1000
    or p_expires_at is null or p_expires_at > now() + interval '4 days' then
    raise exception 'invalid charge details' using errcode = '22023';
  end if;
  update public.sales set entry_charge_id = p_charge_id, entry_pix_copy_paste = p_copy_paste, entry_charge_expires_at = p_expires_at where id = v_sale.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, null, 'entry.charge_created', jsonb_build_object('sale_id', v_sale.id));
end;
$$;

CREATE OR REPLACE FUNCTION public.attach_entry_charge(p_sale_id uuid, p_charge_id text, p_copy_paste text, p_expires_at timestamp with time zone, p_method text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if p_method not in ('customer_pix', 'card', 'store_pix') or (p_method = 'card' and p_copy_paste !~ '^https://') then
    raise exception 'invalid charge details' using errcode = '22023';
  end if;
  perform public.attach_entry_charge(p_sale_id, p_charge_id, p_copy_paste, p_expires_at);
  update public.sales set entry_charge_method = p_method where id = p_sale_id;
end; $$;
