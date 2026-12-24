CREATE OR REPLACE FUNCTION private.check_nfe_catalog_assignment(p_store uuid, p_target uuid, p_meta jsonb) RETURNS text
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare v_product public.store_products; v_receipt private.nfe_catalog_receipts;
begin
  select * into v_receipt from private.nfe_catalog_receipts r where r.store_id=p_store and r.key_hash=p_meta->>'key_hash'
    and r.item=(p_meta->>'item')::integer;
  if found and (v_receipt.product_id is null or v_receipt.product_id is distinct from p_target) then return 'nfe_receipt_product_changed'; end if;
  if p_target is null then return null; end if;
  select * into v_product from public.store_products p where p.id=p_target and p.store_id=p_store;
  if not found then return 'nfe_receipt_product_changed'; end if;
  if v_product.unit<>p_meta->>'unit' then return 'nfe_catalog_unit_mismatch'; end if;
  if v_product.ncm is not null and v_product.ncm<>p_meta->>'ncm' then return 'nfe_catalog_ncm_mismatch'; end if;
  if (p_meta->>'stock_requested')::boolean and v_receipt.received_at is null and (
    not v_product.track_stock or v_product.stock_qty+(p_meta->>'quantity')::numeric>1000000
    or exists(select 1 from public.product_variants v where v.product_id=p_target and v.store_id=p_store and v.active)
  ) then return 'nfe_stock_unavailable'; end if;
  return null;
end;
$$;
