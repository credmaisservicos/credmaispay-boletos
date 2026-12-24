CREATE OR REPLACE FUNCTION private.requested_store_id() RETURNS uuid
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $_$
declare v text;
begin
  begin
    v := (nullif(current_setting('request.headers', true), '')::json) ->> 'x-active-store';
  exception when others then
    return null;
  end;
  if v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return v::uuid; end if;
  return null;
end; $_$;
