CREATE OR REPLACE FUNCTION public.revoke_store_signup_invite(p_invite_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  update public.store_signup_invites set revoked_at = now() where id = p_invite_id and used_at is null and revoked_at is null;
  insert into public.audit_events (actor_id, event_type, details)
  values ((select auth.uid()), 'store.signup_invite_revoked', jsonb_build_object('invite_id', p_invite_id));
end; $$;
