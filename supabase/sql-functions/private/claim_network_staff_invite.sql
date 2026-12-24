CREATE OR REPLACE FUNCTION private.claim_network_staff_invite(p_user_id uuid, p_resend boolean) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_email text;
begin
  if not private.network_staff_eligible(p_user_id, private.network_root_id()) then return null; end if;
  update public.user_memberships m set network_invite_attempt_at = clock_timestamp()
  from auth.users u
  where m.user_id = p_user_id and m.user_id = u.id and m.role = 'store_staff' and not u.is_sso_user
    and u.email is not null and u.email_confirmed_at is null and u.last_sign_in_at is null
    and (m.network_staff_state = 'pending' or m.active)
    and exists (select 1 from private.network_units() n where n.store_id = m.store_id)
    and (m.network_invite_attempt_at is null or (p_resend and m.network_invite_attempt_at < clock_timestamp() - interval '1 minute'))
  returning u.email into v_email;
  if found then
    insert into public.audit_events (store_id, actor_id, event_type, details)
    values (private.network_root_id(), (select auth.uid()), 'store.network_staff_invite_requested',
      jsonb_build_object('target_user_id', p_user_id, 'resend', p_resend));
  end if;
  return v_email;
end;
$$;
