CREATE OR REPLACE FUNCTION public.confirm_customer_verification(p_application_id uuid, p_code_hash text, p_user_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.customer_verifications;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_row from public.customer_verifications where application_id = p_application_id and verified_at is null order by created_at desc limit 1 for update;
  if not found then return 'no_code'; end if;
  if v_row.expires_at < now() then return 'expired'; end if;
  if v_row.attempts >= 5 then return 'locked'; end if;
  if v_row.code_hash <> p_code_hash then
    update public.customer_verifications set attempts = attempts + 1 where id = v_row.id;
    return 'wrong_code';
  end if;
  update public.customer_verifications set verified_at = now() where id = v_row.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_row.store_id, p_application_id, p_user_id, 'customer.verified', jsonb_build_object('channel', v_row.channel, 'hint', v_row.destination_hint));
  return 'verified';
end; $$;
