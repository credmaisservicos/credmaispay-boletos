CREATE OR REPLACE FUNCTION private.protect_accepted_contract() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if old.status = 'accepted' then raise exception 'accepted contracts cannot change' using errcode = '55000'; end if;
  return new;
end;
$$;
