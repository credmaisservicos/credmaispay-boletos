CREATE OR REPLACE FUNCTION public.my_unit_requests() RETURNS TABLE(id uuid, name text, city text, state text, status text, reason text, submitted_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select r.id, r.data ->> 'name', r.data ->> 'city', r.data ->> 'state', r.status, r.reason, r.submitted_at
  from public.store_signup_requests r
  where r.owner_user_id = (select auth.uid()) and r.status in ('pending', 'needs_correction', 'rejected')
    and (select private.mfa_satisfied())
  order by r.submitted_at desc limit 20
$$;
