-- requires: store-network-access.sql

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.operator'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
select public.set_store_network_admin(current_setting('qa.net.root')::uuid, current_setting('qa.net.owner')::uuid);
reset role;

do $$
declare fixture text;
begin
  foreach fixture in array array['invitee', 'outsider', 'cross', 'cancelled', 'suspended', 'suspended_invite'] loop
    perform set_config('qa.nt.' || fixture, gen_random_uuid()::text, true);
  end loop;
end
$$;

insert into auth.users(id, email, raw_app_meta_data, email_confirmed_at, last_sign_in_at)
select id::uuid, id || '@example.invalid',
  case when fixture in ('invitee', 'cancelled', 'suspended_invite') then jsonb_build_object('store_network_invite', current_setting('qa.net.root')) end,
  case when fixture in ('cross', 'suspended') then now() end, case when fixture in ('cross', 'suspended') then now() end
from unnest(array['invitee', 'outsider', 'cross', 'cancelled', 'suspended', 'suspended_invite']) fixture
cross join lateral (select current_setting('qa.nt.' || fixture) as id) ids;

insert into public.user_memberships(user_id, store_id, role, staff_profile) values
  (current_setting('qa.nt.outsider')::uuid, current_setting('qa.net.other')::uuid, 'store_staff', 'caixa'),
  (current_setting('qa.nt.cross')::uuid, current_setting('qa.net.root')::uuid, 'store_staff', 'gerente');
insert into public.user_memberships(user_id, store_id, role, staff_profile, active)
values (current_setting('qa.nt.suspended')::uuid, current_setting('qa.net.root')::uuid, 'store_staff', 'gerente', false);
insert into public.store_branch_access(user_id, store_id, role, staff_profile, staff_permissions) values
  (current_setting('qa.nt.cross')::uuid, current_setting('qa.net.other')::uuid, 'store_staff', 'caixa', '{"caixa_lancar": true}'),
  (current_setting('qa.nt.cross')::uuid, current_setting('qa.net.inactive')::uuid, 'store_staff', 'vendedor', '{}');

insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
select gen_random_uuid(),user_id,'verified','totp',now(),now() from unnest(array[current_setting('qa.net.owner')::uuid]) fixture(user_id);

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.owner'), 'role', 'authenticated', 'aal', 'aal2','amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))))::text, true);
set local role authenticated;
do $$
declare
  root uuid := current_setting('qa.net.root')::uuid;
  branch uuid := current_setting('qa.net.branch')::uuid;
  outsider uuid := current_setting('qa.nt.outsider')::uuid;
  invitee uuid := current_setting('qa.nt.invitee')::uuid;
  grants jsonb := jsonb_build_array(
    jsonb_build_object('store_id', branch, 'profile', 'vendedor', 'permissions', '{"propostas_criar": true, "caixa_lancar": false}'::jsonb),
    jsonb_build_object('store_id', root, 'profile', 'caixa', 'permissions', '{"propostas_criar": false, "caixa_lancar": true}'::jsonb));
  invalid_grants jsonb := grants || jsonb_build_array(
    jsonb_build_object('store_id', current_setting('qa.net.other'), 'profile', 'caixa', 'permissions', '{}'::jsonb));
begin
  perform set_config('request.jwt.claims', jsonb_set(auth.jwt(), '{amr,0,timestamp}',
    to_jsonb(floor(extract(epoch from now())) - 301))::text, true);
  begin
    perform public.prepare_network_staff(invitee::text || '@example.invalid', 'Equipe QA', grants);
    raise exception 'staff invite accepted an expired MFA confirmation';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims', jsonb_set(auth.jwt(), '{amr,0,timestamp}',
    to_jsonb(floor(extract(epoch from now()))))::text, true);
  if public.prepare_network_staff(outsider::text || '@example.invalid', 'Equipe QA', grants)
      is distinct from public.prepare_network_staff('unused@example.invalid', 'Equipe QA', grants) then
    raise exception 'preflight disclosed an unrelated account';
  end if;
  if public.prepare_network_staff(invitee::text || '@example.invalid', 'Equipe QA', grants) is distinct from invitee then
    raise exception 'preflight did not find the reserved account';
  end if;
  if exists (select 1 from public.network_staff(null, null, null, 0) where user_id in (outsider, current_setting('qa.net.local')::uuid)) then
    raise exception 'unrelated staff or branch administrator disclosed';
  end if;
  begin
    perform public.prepare_network_staff(invitee::text || '@example.invalid', 'Equipe QA', invalid_grants);
    raise exception 'preflight authorized a target outside the network';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.save_network_staff(invitee, invalid_grants, 'Equipe QA');
    raise exception 'saved an invalid target';
  exception when insufficient_privilege then null;
  end;
  if exists (select 1 from public.network_staff(null, null, null, 0) where user_id = invitee) then
    raise exception 'partial grants were created';
  end if;
  begin
    perform public.save_network_staff(outsider, grants, 'Equipe QA');
    raise exception 'linked unrelated staff';
  exception when insufficient_privilege then null;
  end;
  perform public.save_network_staff(invitee, grants, 'Equipe QA');
  perform public.save_network_staff(invitee, grants, 'Equipe QA');
  if not exists (select 1 from public.network_staff('Equipe QA', branch, 'pending', 0) n
      where user_id = invitee and jsonb_array_length(n.grants) = 2) then
    raise exception 'missing pending person or distinct grants';
  end if;
  if public.claim_network_staff_invite(invitee, false) is distinct from invitee::text || '@example.invalid'
      or public.claim_network_staff_invite(invitee, false) is not null
      or public.claim_network_staff_invite(invitee, true) is not null
      or public.claim_network_staff_invite(outsider, true) is not null then
    raise exception 'invite claim is not scoped or deduplicated';
  end if;
  perform public.save_network_staff(current_setting('qa.nt.cancelled')::uuid, grants, 'Convite cancelado');
  perform public.remove_network_staff(current_setting('qa.nt.cancelled')::uuid, null);
  perform public.save_network_staff(current_setting('qa.nt.suspended_invite')::uuid, grants, 'Convite suspenso');
  perform public.remove_network_staff(current_setting('qa.nt.suspended')::uuid, null);
  begin
    perform public.save_network_staff(current_setting('qa.nt.suspended')::uuid, grants, 'Conta suspensa');
    raise exception 'reactivated a globally disabled account';
  exception when no_data_found then null;
  end;
end
$$;
reset role;

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.operator'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
select public.set_store_membership_active(current_setting('qa.nt.suspended_invite')::uuid, false);
select public.set_store_membership_active(current_setting('qa.nt.suspended')::uuid, true);
reset role;

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.nt.invitee'), 'role', 'authenticated', 'aal', 'aal1')::text, true);
set local role authenticated;
do $$
begin
  if private.current_store_id() is not null or exists (select 1 from public.my_units()) then
    raise exception 'unaccepted invite grants access';
  end if;
end
$$;
reset role;

update auth.users set email_confirmed_at = now() where id = current_setting('qa.nt.invitee')::uuid;
do $$
begin
  if (select active from public.user_memberships where user_id = current_setting('qa.nt.invitee')::uuid) then
    raise exception 'confirmation alone activated invite';
  end if;
end
$$;
update auth.users set last_sign_in_at = now() where id = current_setting('qa.nt.invitee')::uuid;
update auth.users set email_confirmed_at = now(), last_sign_in_at = now()
where id in (current_setting('qa.nt.cancelled')::uuid, current_setting('qa.nt.suspended_invite')::uuid);

select set_config('request.headers', jsonb_build_object('x-active-store', current_setting('qa.net.branch'))::text, true);
set local role authenticated;
do $$
begin
  if private.current_store_id() is distinct from current_setting('qa.net.branch')::uuid
      or not private.store_can('propostas_criar') or private.store_can('caixa_lancar') then
    raise exception 'invitee branch profile is incorrect';
  end if;
  perform set_config('request.headers', jsonb_build_object('x-active-store', current_setting('qa.net.root'))::text, true);
  if private.current_store_id() is distinct from current_setting('qa.net.root')::uuid
      or private.store_can('propostas_criar') or not private.store_can('caixa_lancar') then
    raise exception 'invitee matrix profile is incorrect';
  end if;
end
$$;
reset role;

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.owner'), 'role', 'authenticated', 'aal', 'aal2','amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))))::text, true);
set local role authenticated;
select public.remove_network_staff(current_setting('qa.nt.invitee')::uuid, current_setting('qa.net.branch')::uuid);
select public.remove_network_staff(current_setting('qa.nt.cross')::uuid, null);
select public.remove_network_staff(current_setting('qa.nt.cross')::uuid, null);
reset role;

do $$
begin
  if (select active from public.user_memberships where user_id = current_setting('qa.nt.cancelled')::uuid) then
    raise exception 'cancelled invitation was activated';
  end if;
  if exists (select 1 from public.user_memberships m where m.active and m.user_id in
    (current_setting('qa.nt.suspended')::uuid, current_setting('qa.nt.suspended_invite')::uuid)) then
    raise exception 'account-level status change restored a revoked grant or triggered suspended invitation';
  end if;
  if (select count(*) from public.audit_events where event_type = 'store.network_staff_saved'
    and details->>'target_user_id' = current_setting('qa.nt.invitee')) <> 2 then
    raise exception 'permission grants were not audited once per unit';
  end if;
  if not exists (select 1 from public.user_memberships m
    where m.user_id = current_setting('qa.nt.cross')::uuid and m.store_id = current_setting('qa.net.other')::uuid
      and m.staff_profile = 'caixa' and m.staff_permissions = '{"caixa_lancar": true}'::jsonb and m.active) then
    raise exception 'removing the network erased an unrelated profile or access';
  end if;
  if exists (select 1 from public.store_branch_access
    where user_id = current_setting('qa.nt.cross')::uuid and store_id = current_setting('qa.net.inactive')::uuid) then
    raise exception 'removing the network retained an inactive branch link';
  end if;
end
$$;

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.nt.invitee'), 'role', 'authenticated', 'aal', 'aal1')::text, true);
select set_config('request.headers', jsonb_build_object('x-active-store', current_setting('qa.net.branch'))::text, true);
set local role authenticated;
do $$
begin
  if private.current_store_id() is not null then raise exception 'same session kept a revoked branch'; end if;
  perform set_config('request.headers', '{}', true);
  if private.current_store_id() is distinct from current_setting('qa.net.root')::uuid then
    raise exception 'remaining unit did not become the default';
  end if;
end
$$;
reset role;
