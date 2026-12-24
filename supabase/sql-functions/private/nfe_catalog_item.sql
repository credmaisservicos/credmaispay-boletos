CREATE OR REPLACE FUNCTION private.nfe_catalog_item(p_fields jsonb, p_margin_bps integer, p_stock boolean) RETURNS jsonb
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $_$
declare
  v_unit text; v_qty numeric; v_cost numeric; v_price numeric; v_barcode text:=nullif(trim(p_fields->>'barcode'),'');
  v_unit_label text:=upper(trim(p_fields->>'unit'));
begin
  if p_fields-array['name','supplier_code','barcode','ncm','unit','quantity','unit_cost','key_hash','item']<>'{}'::jsonb
    or exists(select 1 from jsonb_each(p_fields) f where jsonb_typeof(f.value)<>'null' and jsonb_typeof(f.value)<>
      case when f.key='item' then 'number' else 'string' end)
    or coalesce(p_fields->>'key_hash','') !~ '^[0-9a-f]{64}$' or coalesce(p_fields->>'item','') !~ '^[1-9][0-9]{0,2}$'
    or length(trim(coalesce(p_fields->>'name',''))) not between 2 and 120 or length(trim(p_fields->>'supplier_code'))>60
    or coalesce(p_fields->>'ncm','') !~ '^[0-9]{8}$'
    or coalesce(p_fields->>'quantity','') !~ '^[0-9]{1,11}(\.[0-9]{1,4})?$'
    or coalesce(p_fields->>'unit_cost','') !~ '^[0-9]{1,11}(\.[0-9]{1,10})?$'
    or v_barcode !~ '^[0-9]{8}([0-9]{4,6})?$' then return '{"error":"invalid_nfe_item"}'; end if;
  if (p_fields->>'item')::integer>990 then return '{"error":"invalid_nfe_item"}'; end if;
  v_unit:=case
    when v_unit_label in('UN','UND','UNID','PC','PÇ') then 'un'
    when v_unit_label in('PAR','PR') then 'par'
    when v_unit_label in('CX','CAIXA') then 'caixa'
    when v_unit_label in('KIT','KG','M','M2','SACO','LATA','LITRO') then lower(v_unit_label)
    when v_unit_label in('L','LT') then 'litro'
  end;
  if v_unit is null then return '{"error":"nfe_unsupported_unit"}'; end if;
  v_qty:=(p_fields->>'quantity')::numeric;
  if v_qty<=0 then return '{"error":"invalid_nfe_item"}'; end if;
  if p_stock and (v_qty<>trunc(v_qty) or v_qty>100000) then return '{"error":"nfe_stock_quantity"}'; end if;
  v_cost:=round((p_fields->>'unit_cost')::numeric*100);
  v_price:=ceil(v_cost*10000/(10000-p_margin_bps));
  if v_price not between 1 and 99999999999 then return '{"error":"nfe_price_unavailable"}'; end if;
  return jsonb_build_object('catalog',jsonb_build_object('name',trim(p_fields->>'name'),'barcode',v_barcode,'price_cents',v_price,'cost_cents',v_cost),
    'meta',jsonb_build_object('key_hash',p_fields->>'key_hash','item',(p_fields->>'item')::integer,'ncm',p_fields->>'ncm','unit',v_unit,
      'source_unit',v_unit_label,'quantity',v_qty,'supplier_code',nullif(trim(p_fields->>'supplier_code'),''),'stock_requested',p_stock,'margin_bps',p_margin_bps));
end;
$_$;
