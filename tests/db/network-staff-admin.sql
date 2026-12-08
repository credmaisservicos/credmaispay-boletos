-- requires: store-network-access.sql

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.operator'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
select public.set_store_network_admin(current_setting('qa.net.root')::uuid, current_setting('qa.net.owner')::uuid);
reset role;

-- seller: only in the branch; mixed: branch and an unrelated store; stranger: unrelated store; waiting: invite not accepted.
do $$
declare fixture text;
begin
  foreach fixture in array array['seller', 'mixed', 'stranger', 'waiting'] loop
    perform set_config('qa.na.' || fixture, gen_random_uuid()::text, true);
  end loop;
end
$$;
insert into auth.users(id, email, raw_app_meta_data, email_confirmed_at, last_sign_in_at)
select id::uuid, id || '@example.invalid',
  case when fixture = 'waiting' then jsonb_build_object('store_network_invite', current_setting('qa.net.root')) end,
  case when fixture <> 'waiting' then now() end, case when fixture <> 'waiting' then now() end
from unnest(array['seller', 'mixed', 'stranger', 'waiting']) fixture cross join lateral (select current_setting('qa.na.' || fixture) as id) ids;
update auth.users set email_confirmed_at = now(), last_sign_in_at = now() where id = current_setting('qa.net.local')::uuid;
insert into public.user_memberships(user_id, store_id, role, staff_profile, staff_permissions) values
  (current_setting('qa.na.seller')::uuid, current_setting('qa.net.branch')::uuid, 'store_staff', 'vendedor', '{"clientes_exportar": false}'),
  (current_setting('qa.na.mixed')::uuid, current_setting('qa.net.branch')::uuid, 'store_staff', 'vendedor', '{}'),
  (current_setting('qa.na.stranger')::uuid, current_setting('qa.net.other')::uuid, 'store_staff', 'caixa', '{}');
insert into public.user_memberships(user_id, store_id, role, staff_profile, active, network_staff_state)
values (current_setting('qa.na.waiting')::uuid, current_setting('qa.net.branch')::uuid, 'store_staff', 'caixa', false, 'pending');
insert into public.store_branch_access(user_id, store_id, role, staff_profile)
values (current_setting('qa.na.mixed')::uuid, current_setting('qa.net.other')::uuid, 'store_staff', 'caixa');
insert into auth.sessions(id, user_id)
select gen_random_uuid(), id from unnest(array[current_setting('qa.na.seller')::uuid, current_setting('qa.na.mixed')::uuid, current_setting('qa.net.local')::uuid]) id;
insert into auth.mfa_factors(id, user_id, status, factor_type, created_at, updated_at)
values (gen_random_uuid(), current_setting('qa.net.owner')::uuid, 'verified', 'totp', now(), now());
select set_config('qa.na.owner_claims', jsonb_build_object('sub', current_setting('qa.net.owner'), 'role', 'authenticated', 'aal', 'aal2',
  'amr', jsonb_build_array(jsonb_build_object('method', 'mfa/totp', 'timestamp', floor(extract(epoch from now())))))::text, true);

-- A branch administrator and a person of another store reach nothing.
do $$
declare caller text; target uuid := current_setting('qa.na.seller')::uuid;
begin
  foreach caller in array array[current_setting('qa.net.local'), current_setting('qa.na.stranger')] loop
    insert into auth.mfa_factors(id, user_id, status, factor_type, created_at, updated_at) values (gen_random_uuid(), caller::uuid, 'verified', 'totp', now(), now());
    perform set_config('request.jwt.claims', jsonb_set(current_setting('qa.na.owner_claims')::jsonb, '{sub}', to_jsonb(caller))::text, true);
    set local role authenticated;
    begin perform public.set_network_staff_active(target, false); raise exception 'blocked without network administration'; exception when insufficient_privilege then null; end;
    begin perform public.claim_network_password_reset(target); raise exception 'password link without network administration'; exception when insufficient_privilege then null; end;
    begin perform public.end_network_staff_sessions(target); raise exception 'signed out without network administration'; exception when insufficient_privilege then null; end;
    if exists (select 1 from public.network_staff_controls(array[target])) or exists (select 1 from public.network_team_counts()) then raise exception 'network data disclosed'; end if;
    reset role;
  end loop;
end
$$;

select set_config('request.jwt.claims', current_setting('qa.na.owner_claims'), true);
set local role authenticated;
do $$
declare
  seller uuid := current_setting('qa.na.seller')::uuid; mixed uuid := current_setting('qa.na.mixed')::uuid;
  stranger uuid := current_setting('qa.na.stranger')::uuid; waiting uuid := current_setting('qa.na.waiting')::uuid;
  manager uuid := current_setting('qa.net.local')::uuid; owner uuid := current_setting('qa.net.owner')::uuid; target uuid;
begin
  -- Old second factor.
  perform set_config('request.jwt.claims', jsonb_set(auth.jwt(), '{amr,0,timestamp}', to_jsonb(floor(extract(epoch from now())) - 301))::text, true);
  begin perform public.set_network_staff_active(seller, false); raise exception 'accepted an expired MFA'; exception when insufficient_privilege then null; end;
  begin perform public.claim_network_password_reset(seller); raise exception 'accepted an expired MFA'; exception when insufficient_privilege then null; end;
  begin perform public.end_network_staff_sessions(seller); raise exception 'accepted an expired MFA'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims', current_setting('qa.na.owner_claims'), true);

  if (select (c.active, c.pending, c.inactive) from public.network_team_counts() c where c.store_id = current_setting('qa.net.branch')::uuid) is distinct from (2::bigint, 1::bigint, 0::bigint) then
    raise exception 'wrong branch counts';
  end if;
  if (select count(*) from public.network_staff_controls(array[seller, mixed, stranger, waiting, owner, manager])) <> 3
    or not (select works_outside from public.network_staff_controls(array[mixed])) or (select works_outside from public.network_staff_controls(array[seller])) then
    raise exception 'wrong controls';
  end if;

  -- Nobody outside the network, no administrator and not oneself.
  foreach target in array array[stranger, owner, manager] loop
    begin perform public.set_network_staff_active(target, false); raise exception 'blocked a protected account'; exception when insufficient_privilege then null; end;
  end loop;
  begin perform public.end_network_staff_sessions(stranger); raise exception 'signed out a stranger'; exception when insufficient_privilege then null; end;
  begin perform public.end_network_staff_sessions(owner); raise exception 'signed out oneself'; exception when insufficient_privilege then null; end;
  if public.claim_network_password_reset(stranger) is not null or public.claim_network_password_reset(owner) is not null
    or public.claim_network_password_reset(waiting) is not null then raise exception 'password link for an ineligible account'; end if;

  -- Whole-account actions stop for people who also work elsewhere; the e-mail link only reaches the person.
  if public.set_network_staff_active(mixed, false) <> 'outside' or public.end_network_staff_sessions(mixed) <> 'outside' then raise exception 'touched an outside account'; end if;
  if public.claim_network_password_reset(mixed) is null then raise exception 'missing password link'; end if;
  if public.claim_network_password_reset(manager) is distinct from manager::text || '@example.invalid' or public.claim_network_password_reset(manager) is not null then
    raise exception 'branch manager link is missing or not limited';
  end if;
  if public.end_network_staff_sessions(manager) <> 'ok' then raise exception 'branch manager not signed out'; end if;

  -- Block and unblock keep the grants; a pending invite goes back to pending.
  if public.set_network_staff_active(seller, false) <> 'ok' or public.set_network_staff_active(seller, false) <> 'ok' then raise exception 'not blocked'; end if;
  if public.claim_network_password_reset(seller) is not null then raise exception 'password link for a blocked account'; end if;
  if not (select blocked_here from public.network_staff_controls(array[seller])) then raise exception 'block not shown'; end if;
  if public.set_network_staff_active(waiting, false) <> 'ok' or public.set_network_staff_active(waiting, true) <> 'ok' then raise exception 'invite not handled'; end if;
end
$$;
reset role;

do $$
declare seller uuid := current_setting('qa.na.seller')::uuid;
begin
  if exists (select 1 from public.security_events where event_type = 'password.reset_requested' and store_id is distinct from current_setting('qa.net.root')::uuid) then
    raise exception 'password request recorded outside the head office';
  end if;
  if exists (select 1 from auth.sessions where user_id in (seller, current_setting('qa.net.local')::uuid)) then raise exception 'sessions survived'; end if;
  if not exists (select 1 from auth.sessions where user_id = current_setting('qa.na.mixed')::uuid) then raise exception 'outside sessions ended'; end if;
  if (select (active, staff_profile, staff_permissions) from public.user_memberships where user_id = seller) is distinct from (false, 'vendedor'::text, '{"clientes_exportar": false}'::jsonb) then
    raise exception 'block changed the grants';
  end if;
  if (select network_staff_state from public.user_memberships where user_id = current_setting('qa.na.waiting')::uuid) is distinct from 'pending' then raise exception 'invite lost'; end if;
  if (select count(*) from public.audit_events where event_type = 'store.member_status_changed' and details->>'target_user_id' = seller::text and details->>'by' = 'network_admin') <> 1 then
    raise exception 'block not audited once';
  end if;
end
$$;

-- CredMaisPay blocks the account too: the network administrator can no longer undo it.
select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.operator'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
select public.set_store_membership_active(current_setting('qa.na.seller')::uuid, false);
reset role;
select set_config('request.jwt.claims', current_setting('qa.na.owner_claims'), true);
set local role authenticated;
do $$
begin
  if public.set_network_staff_active(current_setting('qa.na.seller')::uuid, true) <> 'unavailable' then raise exception 'undid a block made by the operator'; end if;
end
$$;
reset role;
select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.operator'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
select public.set_store_membership_active(current_setting('qa.na.seller')::uuid, true);
reset role;
select set_config('request.jwt.claims', current_setting('qa.na.owner_claims'), true);
set local role authenticated;
do $$
declare seller uuid := current_setting('qa.na.seller')::uuid;
begin
  if public.set_network_staff_active(seller, false) <> 'ok' or public.set_network_staff_active(seller, true) <> 'ok'
    or not exists (select 1 from public.network_staff(null, null, 'active', 0) n where n.user_id = seller) then raise exception 'own block not undone'; end if;
end
$$;
reset role;
