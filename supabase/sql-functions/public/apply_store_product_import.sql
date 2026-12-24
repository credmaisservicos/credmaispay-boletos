CREATE OR REPLACE FUNCTION public.apply_store_product_import(p_job_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.uid()) is null or (select private.current_store_id()) is null or not (select private.store_can('produtos_importar')) then
    raise exception 'product import access required' using errcode='42501';
  end if;
  if not exists(select 1 from public.import_jobs j where j.id=p_job_id and j.parent_job_id is null and j.total_rows<=500
      and j.store_id=(select private.current_store_id()) and j.kind='products' and j.origin<>'nfe') then
    raise exception 'product import unavailable' using errcode='42501';
  end if;
  return private.apply_store_product_import(p_job_id);
end;
$$;
