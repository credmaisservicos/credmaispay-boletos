CREATE OR REPLACE FUNCTION public.finish_stock_transfer(p_id uuid, p_action text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_t public.stock_transfers;
  v_network boolean;
  v_unit uuid := (select private.current_store_id());
begin
  if p_action not in ('receber', 'cancelar') then raise exception 'invalid action' using errcode = '22023'; end if;
  select * into v_t from public.stock_transfers where id = p_id for update;
  if not found then raise exception 'transfer not found' using errcode = 'P0002'; end if;
  v_network := exists (select 1 from private.network_units() u where u.store_id = v_t.from_store_id)
    and exists (select 1 from private.network_units() u where u.store_id = v_t.to_store_id);
  if not (v_network or ((select private.store_can('estoque_movimentar'))
      and v_unit = case when p_action = 'receber' then v_t.to_store_id else v_t.from_store_id end)) then
    raise exception 'transfer access required' using errcode = '42501';
  end if;
  if v_t.status <> 'em_transito' then return 'already'; end if;
  if p_action = 'receber' then
    perform private.transfer_stock_move(v_t.to_store_id, v_t.to_product_id, v_t.to_variant_id, v_t.quantity, 'transferencia_entrada', v_t.id);
  else
    perform private.transfer_stock_move(v_t.from_store_id, v_t.from_product_id, v_t.from_variant_id, v_t.quantity, 'transferencia_entrada', v_t.id);
  end if;
  update public.stock_transfers set status = case when p_action = 'receber' then 'recebida' else 'cancelada' end,
    finished_by = (select auth.uid()), finished_at = now() where id = p_id;
  insert into public.audit_events(store_id, actor_id, event_type, details)
  values (case when p_action = 'receber' then v_t.to_store_id else v_t.from_store_id end, (select auth.uid()),
    case when p_action = 'receber' then 'stock.transfer_received' else 'stock.transfer_cancelled' end,
    jsonb_build_object('transfer_id', v_t.id, 'quantity', v_t.quantity));
  return 'ok';
end; $$;
