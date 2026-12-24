CREATE OR REPLACE FUNCTION public.create_store_signup_invite(p_token_hash text, p_label text, p_days integer) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_id uuid;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if coalesce(p_token_hash, '') !~ '^[0-9a-f]{64}$' or coalesce(p_days, 0) not between 1 and 30 then
    raise exception 'invalid invite' using errcode = '22023';
  end if;
  insert into public.store_signup_invites (token_hash, label, created_by, expires_at)
  values (p_token_hash, nullif(left(trim(coalesce(p_label, '')), 120), ''), (select auth.uid()), now() + make_interval(days => p_days))
  returning id into v_id;
  insert into public.audit_events (actor_id, event_type, details)
  values ((select auth.uid()), 'store.signup_invited', jsonb_build_object('invite_id', v_id, 'label', p_label, 'days', p_days));
  return v_id;
end; $_$;
