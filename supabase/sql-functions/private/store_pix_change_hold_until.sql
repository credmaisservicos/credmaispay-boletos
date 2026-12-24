CREATE OR REPLACE FUNCTION private.store_pix_change_hold_until(p_id uuid) RETURNS timestamp with time zone
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select case when count(*)=2 then max(n.accepted_at)+interval '24 hours' end
  from private.store_pix_change_notices n where n.request_id=p_id and n.status='accepted';
$$;
