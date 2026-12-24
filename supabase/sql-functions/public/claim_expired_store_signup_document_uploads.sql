CREATE OR REPLACE FUNCTION public.claim_expired_store_signup_document_uploads(p_limit integer DEFAULT 25) RETURNS TABLE(upload_id uuid, object_path text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  return query
  with picked as (
    select u.id from public.store_signup_document_uploads u
    where u.created_at <= now() - interval '1 hour'
      and (u.cleanup_claimed_at is null or u.cleanup_claimed_at < now() - interval '30 minutes')
    order by u.created_at
    for update skip locked
    limit least(greatest(coalesce(p_limit, 25), 1), 100)
  ), claimed as (
    update public.store_signup_document_uploads u
    set cleanup_claimed_at = now(), cleanup_attempts = u.cleanup_attempts + 1
    from picked p where u.id = p.id
    returning u.id, u.object_path
  )
  select c.id, c.object_path from claimed c;
end; $$;
