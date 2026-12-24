CREATE OR REPLACE FUNCTION public.claim_network_password_reset(p_user_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_root uuid := private.network_root_id(); v_email text;
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode = '42501'; end if;
  if v_root is null then raise exception 'network administrator required' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('network-password:' || p_user_id::text, 0));
  select u.email::text into v_email
  from public.user_memberships m join auth.users u on u.id = m.user_id
  where m.user_id = p_user_id and m.active and not u.is_sso_user and u.email_confirmed_at is not null
    and (private.network_staff_eligible(p_user_id, v_root) or private.is_network_branch_manager(p_user_id));
  if v_email is null or exists (
    select 1 from public.security_events e where e.event_type = 'password.reset_requested'
      and e.target_user_id = p_user_id and e.created_at > clock_timestamp() - interval '1 minute'
  ) then return null; end if;
  -- Recorded in the head office: the first unit of the person may be a store of another company.
  insert into public.security_events (created_at, actor_id, event_type, store_id, target_user_id, details)
  values (clock_timestamp(), (select auth.uid()), 'password.reset_requested', v_root, p_user_id, '{"by": "network_admin"}'::jsonb);
  return v_email;
end;
$$;
