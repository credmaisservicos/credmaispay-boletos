CREATE OR REPLACE FUNCTION private.settle_entry(p_sale_id uuid, p_paid_at timestamp with time zone, p_event_type text, p_actor uuid, p_details jsonb DEFAULT '{}'::jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_sale public.sales;
  v_share bigint;
begin
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
  update public.sales
  set entry_status = 'paid', entry_paid_at = coalesce(p_paid_at, now()),
      entry_paid_method = case when p_details->>'method' in ('bank', 'manual') then p_details->>'method' end
  where id = v_sale.id;
  v_share := private.net_payout_cents(v_sale.id, 0, v_sale.entry_cents);
  if v_share > 0 then
    insert into public.store_payouts (store_id, sale_id, source, amount_cents, gross_cents, commission_cents)
    values (v_sale.store_id, v_sale.id, 'entry', v_share, v_sale.entry_cents, greatest(v_sale.entry_cents - v_share, 0))
    on conflict do nothing;
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, p_actor, p_event_type,
    jsonb_build_object('sale_id', v_sale.id, 'payout_cents', v_share, 'commission_cents', greatest(v_sale.entry_cents - v_share, 0)) || coalesce(p_details, '{}'::jsonb));
end;
$$;
