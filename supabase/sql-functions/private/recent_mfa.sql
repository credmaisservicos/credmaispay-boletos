CREATE OR REPLACE FUNCTION private.recent_mfa(p_seconds integer DEFAULT 300) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
  select coalesce((select auth.jwt()->>'aal'),'')='aal2'
    and exists(select 1 from auth.mfa_factors f where f.user_id=(select auth.uid()) and f.status='verified')
    and exists (
      select 1 from jsonb_array_elements(case when jsonb_typeof((select auth.jwt()->'amr'))='array'
        then (select auth.jwt()->'amr') else '[]'::jsonb end) entry
      where entry->>'method' in ('otp','totp','phone','mfa/totp','mfa/phone')
        and case when jsonb_typeof(entry->'timestamp')='number' and entry->>'timestamp' ~ '^[0-9]{1,12}$'
          then (entry->>'timestamp')::bigint between floor(extract(epoch from now()))-p_seconds and floor(extract(epoch from now()))
          else false end
    );
$_$;
