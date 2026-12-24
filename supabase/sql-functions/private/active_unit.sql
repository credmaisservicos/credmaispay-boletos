CREATE OR REPLACE FUNCTION private.active_unit() RETURNS TABLE(store_id uuid, role text, staff_profile text, staff_permissions jsonb)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with request as (
    select case when coalesce(nullif(current_setting('request.headers', true), '')::jsonb ? 'x-active-store', false)
      then private.requested_store_id()
      else (select m.store_id from public.user_memberships m where m.user_id = (select auth.uid()))
    end as store_id
  )
  select u.store_id, u.role, u.staff_profile, u.staff_permissions
  from request r join public.stores s on s.id = r.store_id and s.active
  cross join lateral private.account_store_units(s.id) u
$$;
