CREATE OR REPLACE FUNCTION public.finish_customer_contact_change(p_id uuid, p_token text, p_actor uuid, p_code_hash text, p_old_code_hash text, p_cancel boolean DEFAULT false, p_recovery_token text DEFAULT NULL::text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v public.customer_contact_changes; v_cpf text; v_store uuid; v_hash text; v_portal_count integer := 0; v_payment_count integer := 0;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select cpf into v_cpf from public.customer_contact_changes where id = p_id;
  if v_cpf is null then return 'denied'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_cpf,0));
  select * into v from public.customer_contact_changes where id = p_id for update;
  if p_cancel and p_actor is null and private.customer_session_cpf(p_token) = v.cpf then
    -- A currently signed-in holder of this CPF may veto an unsolicited recovery or another device's request.
    v_hash := encode(extensions.digest(p_token,'sha256'),'hex');
  elsif p_cancel and p_actor is not null and exists(select 1 from public.user_memberships where user_id = p_actor and active and role = 'operator' and operator_role = 'admin') then
    null;
  elsif v.actor_id is not null then
    if not exists(select 1 from public.user_memberships where user_id = v.actor_id and active and role = 'operator' and operator_role = 'admin') then return 'denied'; end if;
    if p_cancel then
      if p_actor is distinct from v.actor_id and (coalesce(p_recovery_token,'') !~ '^[A-Za-z0-9_-]{43}$' or v.recovery_token_hash is distinct from encode(extensions.digest(p_recovery_token,'sha256'),'hex')) then return 'denied'; end if;
    elsif p_actor is not null or coalesce(p_recovery_token,'') !~ '^[A-Za-z0-9_-]{43}$' or v.recovery_token_hash is distinct from encode(extensions.digest(p_recovery_token,'sha256'),'hex') then return 'denied'; end if;
  else
    if p_actor is not null or private.customer_session_cpf(p_token) is distinct from v.cpf then return 'denied'; end if;
    v_hash := encode(extensions.digest(p_token,'sha256'),'hex');
    if v_hash is distinct from v.session_hash then return 'denied'; end if;
  end if;
  if v.status <> 'active' then return 'closed'; end if;
  if p_cancel then
    update public.customer_contact_changes set status = 'cancelled',finished_at = now() where id = p_id;
    insert into public.audit_events(store_id,actor_id,event_type,details) select store_id,p_actor,'customer.contact_change_cancelled',
      jsonb_build_object('change_id',p_id,'session_id',(select id from public.customer_sessions where token_hash = v_hash),
        'cancelled_by',case when p_actor is not null then 'administrator' when v_hash is not null then 'customer_session' else 'recovery_link_holder' end) from public.customers where id = v.customer_id;
    return 'cancelled';
  end if;
  if v.expires_at <= now() then return 'expired'; end if;
  if v.attempts >= 5 then return 'locked'; end if;
  if v.code_hash is distinct from p_code_hash or (v.actor_id is null and v.old_code_hash is distinct from p_old_code_hash) then
    update public.customer_contact_changes set attempts = attempts + 1 where id = p_id;
    return case when v.attempts >= 4 then 'locked' else 'wrong_code' end;
  end if;
  -- Login issuers use the same advisory lock. Locks on OTP/passkey rows serialize in-flight verifications.
  perform pg_advisory_xact_lock(hashtext('customer_login:' || v.cpf));
  update public.customer_login_codes set used_at = coalesce(used_at,now()) where cpf = v.cpf;
  update public.customer_login_links set used_at = coalesce(used_at,now()) where cpf = v.cpf;
  update public.customer_sessions set revoked_at = now() where cpf = v.cpf and revoked_at is null and (v.actor_id is not null or token_hash <> v.session_hash);
  if v.actor_id is not null then
    delete from public.customer_passkeys where cpf = v.cpf;
    update public.customer_portal_links l set revoked_at = now() from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
      where l.sale_id = s.id and c.cpf = v.cpf and l.revoked_at is null;
    get diagnostics v_portal_count = row_count;
    update public.payment_links l set expires_at = least(l.expires_at,now()) from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
      where l.sale_id = s.id and c.cpf = v.cpf and l.expires_at > now();
    get diagnostics v_payment_count = row_count;
  end if;
  delete from public.webauthn_challenges where cpf = v.cpf;
  update public.customer_contact_changes set status = 'verified',finished_at = now() where id = p_id;
  insert into public.customer_verified_contacts(cpf,phone,email,updated_at) values(v.cpf,case when v.channel = 'phone' then v.new_value end,case when v.channel = 'email' then v.new_value end,clock_timestamp())
    on conflict(cpf) do update set phone = case when v.channel = 'phone' then excluded.phone else customer_verified_contacts.phone end,
      email = case when v.channel = 'email' then excluded.email else customer_verified_contacts.email end,updated_at = clock_timestamp();
  update public.customers set phone = case when v.channel = 'phone' then v.new_value else phone end,
    email = case when v.channel = 'email' then v.new_value else email end,updated_at = now() where cpf = v.cpf;
  for v_store in select distinct store_id from public.customers where cpf = v.cpf loop
    insert into public.audit_events(store_id,actor_id,event_type,details) values(v_store,v.actor_id,'customer.contact_verified',
      jsonb_build_object('change_id',v.id,'channel',v.channel,'recovery',v.actor_id is not null,'source_customer_id',v.customer_id,
        'confirmed_by',case when v.actor_id is not null then 'new_contact_holder' else 'customer_session_and_both_contacts' end,'authorized_by',v.actor_id,
        'session_id',(select id from public.customer_sessions where token_hash = v.session_hash),'other_sessions_revoked',true,'passkeys_removed',v.actor_id is not null,
        'portal_links_revoked',v_portal_count,'payment_links_expired',v_payment_count));
  end loop;
  return 'ok';
end; $_$;
