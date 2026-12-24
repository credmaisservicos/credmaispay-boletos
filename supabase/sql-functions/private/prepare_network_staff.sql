CREATE OR REPLACE FUNCTION private.prepare_network_staff(p_email text, p_name text, p_grants jsonb) RETURNS uuid
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_root uuid := private.assert_network_staff_grants(p_grants);
begin
  if coalesce(length(btrim(p_name)), 0) not between 2 and 80 or coalesce(length(btrim(p_email)), 0) not between 3 and 254 then
    raise exception 'invalid name or email' using errcode = '22023';
  end if;
  -- A null result reveals neither the identity nor the existence of accounts outside this network.
  return (
    select u.id from auth.users u
    where u.email = lower(btrim(p_email)) and not u.is_sso_user
      and private.network_staff_eligible(u.id, v_root)
    limit 1
  );
end;
$$;
