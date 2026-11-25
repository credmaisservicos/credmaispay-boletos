-- Recover abandoned identity comparisons without allowing an older worker to overwrite a newer attempt.
create function public.cleanup_stale_identity_captures(p_limit integer default 200)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_pending integer; v_expired integer; v_inconclusive integer;
begin
  if (select auth.role()) <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_limit is null or p_limit not between 1 and 1000 then
    raise exception 'invalid cleanup limit' using errcode = '22023';
  end if;

  with stale as (
    select id from public.application_identity_checks
    where status = 'processing' and coalesce(lease_expires_at, '-infinity'::timestamptz) <= now()
    order by lease_expires_at nulls first, id
    for update skip locked
    limit p_limit
  ), updated as (
    update public.application_identity_checks c
    set status = case when c.expires_at <= now() then 'expired' when c.attempts >= 3 then 'inconclusive' else 'pending' end,
      finished_at = case when c.expires_at <= now() or c.attempts >= 3 then now() else null end,
      lease_expires_at = null,
      result = case when c.expires_at <= now() or c.attempts >= 3
        then jsonb_build_object('reason', 'servico_indisponivel') else c.result end
    from stale where c.id = stale.id
    returning c.status
  )
  select count(*) filter (where status = 'pending')::integer,
    count(*) filter (where status = 'expired')::integer,
    count(*) filter (where status = 'inconclusive')::integer
  into v_pending, v_expired, v_inconclusive from updated;

  return jsonb_build_object('retryable', coalesce(v_pending, 0), 'expired', coalesce(v_expired, 0),
    'inconclusive', coalesce(v_inconclusive, 0));
end;
$$;
revoke all on function public.cleanup_stale_identity_captures(integer) from public, anon, authenticated;
grant execute on function public.cleanup_stale_identity_captures(integer) to service_role;

notify pgrst, 'reload schema';
