CREATE OR REPLACE FUNCTION public.customer_contact_recovery_info(p_id uuid, p_recovery_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v public.customer_contact_changes;
begin
  if coalesce(p_recovery_token,'') !~ '^[A-Za-z0-9_-]{43}$' then return null; end if;
  select * into v from public.customer_contact_changes where id = p_id and recovery_token_hash = encode(extensions.digest(p_recovery_token,'sha256'),'hex')
    and actor_id is not null and status = 'active' and expires_at > now();
  if not found or not exists(select 1 from public.user_memberships where user_id = v.actor_id and active and role = 'operator' and operator_role = 'admin') then return null; end if;
  return jsonb_build_object('channel',v.channel,'expires_at',v.expires_at);
end; $_$;
