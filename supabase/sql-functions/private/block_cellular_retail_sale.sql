CREATE OR REPLACE FUNCTION private.block_cellular_retail_sale() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if exists (select 1 from public.stores s where s.id=new.store_id and s.segment='celulares') then
    raise exception 'cellular stores must sell through credit proposals' using errcode='55000';
  end if;
  return new;
end; $$;
