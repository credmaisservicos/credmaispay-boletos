CREATE OR REPLACE FUNCTION public.store_network_transfers(p_status text DEFAULT NULL::text, p_page integer DEFAULT 1) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_units uuid[]; v_page integer := least(greatest(coalesce(p_page, 1), 1), 1000);
begin
  select array_agg(u.store_id) into v_units from private.network_units() u;
  if v_units is null then raise exception 'network administration required' using errcode = '42501'; end if;
  if p_status is not null and p_status not in ('em_transito', 'recebida', 'cancelada') then raise exception 'invalid status' using errcode = '22023'; end if;
  return jsonb_build_object('page', v_page, 'items', coalesce((select jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc, x.id) from (
    select t.id, t.from_store_id, t.to_store_id, t.quantity, t.status, t.note, t.created_at, t.finished_at,
      p.name as product_name, v.attributes as variant_attributes
    from public.stock_transfers t
    join public.store_products p on p.id = t.from_product_id
    left join public.product_variants v on v.id = t.from_variant_id
    where t.from_store_id = any(v_units) and t.to_store_id = any(v_units) and (p_status is null or t.status = p_status)
    order by t.created_at desc, t.id limit 30 offset (v_page - 1) * 30) x), '[]'::jsonb));
end; $$;
