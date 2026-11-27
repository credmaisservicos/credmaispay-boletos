create function public.operator_store_signup_invitation(p_store_id uuid,p_claim boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_request uuid;
  v_email text;
  v_store_name text;
  v_user uuid;
  v_confirmed boolean;
  v_membership public.user_memberships;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  if p_claim then
    if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
    perform pg_advisory_xact_lock(hashtextextended('store-signup-access:'||p_store_id,0));
  end if;

  select r.id,lower(trim(r.data->>'responsible_email')),s.name into v_request,v_email,v_store_name
  from public.store_signup_requests r join public.stores s on s.id=r.store_id and s.active
  where r.store_id=p_store_id and r.status='approved' and r.origin<>'unit'
  order by r.reviewed_at desc nulls last,r.id desc limit 1;
  if v_request is null or nullif(v_email,'') is null then return null; end if;

  select u.id,u.email_confirmed_at is not null into v_user,v_confirmed from auth.users u
  where lower(u.email)=v_email order by (u.email_confirmed_at is not null) desc,u.id limit 1;
  if v_user is not null then
    select * into v_membership from public.user_memberships where user_id=v_user;
    if v_membership.user_id is not null then
      if v_membership.store_id is distinct from p_store_id or v_membership.role<>'store_admin' or not v_membership.active then
        return jsonb_build_object('state','conflict');
      end if;
      if v_confirmed then return jsonb_build_object('state','active'); end if;
    end if;
  end if;

  if p_claim then
    if exists(select 1 from public.audit_events where store_id=p_store_id and event_type='store.signup_access_requested'
      and created_at > now()-interval '2 minutes') then return jsonb_build_object('state','cooldown'); end if;
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(p_store_id,(select auth.uid()),'store.signup_access_requested',jsonb_build_object('request_id',v_request));
  end if;
  return jsonb_build_object('state',case when v_confirmed then 'link' else 'pending' end,'email',v_email,
    'request_id',v_request,'store_name',v_store_name,'user_id',v_user,'assigned',v_membership.user_id is not null);
end $$;

revoke all on function public.operator_store_signup_invitation(uuid,boolean) from public,anon;
grant execute on function public.operator_store_signup_invitation(uuid,boolean) to authenticated;
