CREATE OR REPLACE FUNCTION private.preserve_asaas_transfer_end_to_end() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if old.pix_end_to_end_id is not null and
    (new.pix_end_to_end_id,new.kind,new.environment,new.remote_id) is distinct from
    (old.pix_end_to_end_id,old.kind,old.environment,old.remote_id) then
    raise exception 'confirmed transfer identifier is immutable' using errcode='22023';
  end if;
  return new;
end;
$$;
