CREATE OR REPLACE FUNCTION private.single_credit_operator() RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case when count(*) = 1 then (array_agg(m.user_id order by m.user_id))[1] else null end
  from public.user_memberships m
  where m.role = 'operator'
    and m.operator_role = 'admin'
    and m.active
    and m.store_id is null
$$;
