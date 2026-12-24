CREATE OR REPLACE FUNCTION public.preview_store_product_import(p_rows jsonb, p_mode text DEFAULT 'fill_missing'::text) RETURNS uuid
    LANGUAGE sql
    SET search_path TO ''
    AS $$
  select public.preview_store_product_import(p_rows,p_mode,'json')
$$;

CREATE OR REPLACE FUNCTION public.preview_store_product_import(p_rows jsonb, p_mode text, p_origin text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_rows jsonb; v_job uuid;
begin
  if (select auth.uid()) is null or (select private.current_store_id()) is null or not (select private.store_can('produtos_importar')) then
    raise exception 'product import access required' using errcode='42501';
  end if;
  if p_origin is null or p_origin not in('spreadsheet','json') then raise exception 'invalid product import origin' using errcode='22023'; end if;
  if p_origin is distinct from 'spreadsheet' or jsonb_typeof(p_rows) is distinct from 'array' then
    return private.preview_store_product_import(p_rows,p_mode,p_origin);
  end if;
  if jsonb_array_length(p_rows) not between 1 and 500 or octet_length(p_rows::text)>262144
    or exists(select 1 from jsonb_array_elements(p_rows) f where jsonb_typeof(f)<>'object'
      or (f ? 'line' and (jsonb_typeof(f->'line') is distinct from 'number' or (f->>'line') !~ '^[1-9][0-9]{0,6}$'))) then
    raise exception 'invalid product spreadsheet positions' using errcode='22023';
  end if;
  select jsonb_agg(x.fields-'line' order by x.row_number) into v_rows
  from jsonb_array_elements(p_rows) with ordinality x(fields,row_number);
  v_job:=private.preview_store_product_import(v_rows,p_mode,p_origin);
  update public.import_rows r set source_line=(x.fields->>'line')::integer
  from jsonb_array_elements(p_rows) with ordinality x(fields,row_number)
  where r.job_id=v_job and r.store_id=(select private.current_store_id()) and r.row_number=x.row_number and x.fields ? 'line';
  return v_job;
end;
$_$;
