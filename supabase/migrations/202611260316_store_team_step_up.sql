-- Keep existing tenant rules and require a recent Auth factor at each staff mutation boundary.

alter function public.assign_store_staff(uuid) set schema private;
revoke all on function private.assign_store_staff(uuid) from public,anon,authenticated,service_role;
grant execute on function private.assign_store_staff(uuid) to current_user;

create function public.assign_store_staff(p_user_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='42501'; end if;
  perform private.assign_store_staff(p_user_id);
end;
$$;
revoke all on function public.assign_store_staff(uuid) from public,anon;
grant execute on function public.assign_store_staff(uuid) to authenticated;

alter function public.set_store_staff_profile(uuid,text) set schema private;
revoke all on function private.set_store_staff_profile(uuid,text) from public,anon,authenticated,service_role;
grant execute on function private.set_store_staff_profile(uuid,text) to current_user;

create function public.set_store_staff_profile(p_user_id uuid,p_profile text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='42501'; end if;
  perform private.set_store_staff_profile(p_user_id,p_profile);
end;
$$;
revoke all on function public.set_store_staff_profile(uuid,text) from public,anon;
grant execute on function public.set_store_staff_profile(uuid,text) to authenticated;

alter function public.set_store_staff_permissions(uuid,jsonb) set schema private;
revoke all on function private.set_store_staff_permissions(uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function private.set_store_staff_permissions(uuid,jsonb) to current_user;

create function public.set_store_staff_permissions(p_user_id uuid,p_permissions jsonb)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='42501'; end if;
  perform private.set_store_staff_permissions(p_user_id,p_permissions);
end;
$$;
revoke all on function public.set_store_staff_permissions(uuid,jsonb) from public,anon;
grant execute on function public.set_store_staff_permissions(uuid,jsonb) to authenticated;

alter function public.set_store_staff_active(uuid,boolean) set schema private;
revoke all on function private.set_store_staff_active(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function private.set_store_staff_active(uuid,boolean) to current_user;

create function public.set_store_staff_active(p_user_id uuid,p_active boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='42501'; end if;
  perform private.set_store_staff_active(p_user_id,p_active);
end;
$$;
revoke all on function public.set_store_staff_active(uuid,boolean) from public,anon;
grant execute on function public.set_store_staff_active(uuid,boolean) to authenticated;

alter function public.grant_unit_staff_access(uuid,uuid,text) set schema private;
revoke all on function private.grant_unit_staff_access(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function private.grant_unit_staff_access(uuid,uuid,text) to current_user;

create function public.grant_unit_staff_access(p_user_id uuid,p_store_id uuid,p_profile text)
returns text language plpgsql security definer set search_path='' as $$
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='42501'; end if;
  return private.grant_unit_staff_access(p_user_id,p_store_id,p_profile);
end;
$$;
revoke all on function public.grant_unit_staff_access(uuid,uuid,text) from public,anon;
grant execute on function public.grant_unit_staff_access(uuid,uuid,text) to authenticated;

alter function public.set_unit_staff_profile(uuid,uuid,text) set schema private;
revoke all on function private.set_unit_staff_profile(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function private.set_unit_staff_profile(uuid,uuid,text) to current_user;

create function public.set_unit_staff_profile(p_user_id uuid,p_store_id uuid,p_profile text)
returns text language plpgsql security definer set search_path='' as $$
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='42501'; end if;
  return private.set_unit_staff_profile(p_user_id,p_store_id,p_profile);
end;
$$;
revoke all on function public.set_unit_staff_profile(uuid,uuid,text) from public,anon;
grant execute on function public.set_unit_staff_profile(uuid,uuid,text) to authenticated;

alter function public.revoke_unit_staff_access(uuid,uuid) set schema private;
revoke all on function private.revoke_unit_staff_access(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function private.revoke_unit_staff_access(uuid,uuid) to current_user;

create function public.revoke_unit_staff_access(p_user_id uuid,p_store_id uuid)
returns text language plpgsql security definer set search_path='' as $$
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='42501'; end if;
  return private.revoke_unit_staff_access(p_user_id,p_store_id);
end;
$$;
revoke all on function public.revoke_unit_staff_access(uuid,uuid) from public,anon;
grant execute on function public.revoke_unit_staff_access(uuid,uuid) to authenticated;

alter function public.prepare_network_staff(text,text,jsonb) set schema private;
revoke all on function private.prepare_network_staff(text,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function private.prepare_network_staff(text,text,jsonb) to current_user;

create function public.prepare_network_staff(p_email text,p_name text,p_grants jsonb)
returns uuid language plpgsql stable security definer set search_path='' as $$
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='42501'; end if;
  return private.prepare_network_staff(p_email,p_name,p_grants);
end;
$$;
revoke all on function public.prepare_network_staff(text,text,jsonb) from public,anon;
grant execute on function public.prepare_network_staff(text,text,jsonb) to authenticated;

alter function public.save_network_staff(uuid,jsonb,text) set schema private;
revoke all on function private.save_network_staff(uuid,jsonb,text) from public,anon,authenticated,service_role;
grant execute on function private.save_network_staff(uuid,jsonb,text) to current_user;

create function public.save_network_staff(p_user_id uuid,p_grants jsonb,p_name text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='42501'; end if;
  perform private.save_network_staff(p_user_id,p_grants,p_name);
end;
$$;
revoke all on function public.save_network_staff(uuid,jsonb,text) from public,anon;
grant execute on function public.save_network_staff(uuid,jsonb,text) to authenticated;

alter function public.claim_network_staff_invite(uuid,boolean) set schema private;
revoke all on function private.claim_network_staff_invite(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function private.claim_network_staff_invite(uuid,boolean) to current_user;

create function public.claim_network_staff_invite(p_user_id uuid,p_resend boolean)
returns text language plpgsql security definer set search_path='' as $$
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='42501'; end if;
  return private.claim_network_staff_invite(p_user_id,p_resend);
end;
$$;
revoke all on function public.claim_network_staff_invite(uuid,boolean) from public,anon;
grant execute on function public.claim_network_staff_invite(uuid,boolean) to authenticated;

alter function public.remove_network_staff(uuid,uuid) set schema private;
revoke all on function private.remove_network_staff(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function private.remove_network_staff(uuid,uuid) to current_user;

create function public.remove_network_staff(p_user_id uuid,p_store_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='42501'; end if;
  perform private.remove_network_staff(p_user_id,p_store_id);
end;
$$;
revoke all on function public.remove_network_staff(uuid,uuid) from public,anon;
grant execute on function public.remove_network_staff(uuid,uuid) to authenticated;

notify pgrst,'reload schema';
