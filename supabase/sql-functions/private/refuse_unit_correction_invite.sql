CREATE OR REPLACE FUNCTION private.refuse_unit_correction_invite() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if exists (select 1 from public.store_signup_requests r where r.id = new.parent_request_id and r.origin = 'unit') then
    raise exception 'unit requests are corrected by the owner' using errcode = '22023';
  end if;
  return new;
end; $$;
