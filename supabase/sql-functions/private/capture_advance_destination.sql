CREATE OR REPLACE FUNCTION private.capture_advance_destination() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  insert into private.advance_destination_snapshots(payout_id,destination_sha256)
  select new.id,encode(extensions.digest(private.store_advance_snapshot(new.sale_id,s)::text,'sha256'),'hex')
  from public.stores s where s.id=new.store_id;
  return null;
end;
$$;
