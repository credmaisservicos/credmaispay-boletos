-- Store staff permission profiles (gerente, vendedor, caixa), branches with the same people
-- (one user switching between linked stores), and customer app sign-in with passkeys (biometrics).

-- ---------------------------------------------------------------------------------------------
-- Staff profiles. Null keeps the current behavior (full staff access, same as gerente).
--   gerente: sells and sees finance; vendedor: sells, no finance; caixa: finance, can't start sales.
alter table public.user_memberships add column staff_profile text check (staff_profile in ('gerente', 'vendedor', 'caixa'));
alter table public.user_memberships add constraint user_memberships_profile_staff check (staff_profile is null or role = 'store_staff');

create or replace function private.store_can(p_capability text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when m.role = 'store_admin' then true
      when m.role = 'store_staff' then case coalesce(m.staff_profile, 'gerente')
        when 'gerente' then true
        when 'vendedor' then p_capability = 'vender'
        when 'caixa' then p_capability = 'financeiro'
        else false end
      else false end
    from public.user_memberships m
    where m.user_id = (select auth.uid()) and m.active and m.store_id = (select private.current_store_id())), false)
$$;
revoke all on function private.store_can(text) from public, anon;
grant execute on function private.store_can(text) to authenticated;

drop policy applications_insert on public.applications;
create policy applications_insert on public.applications for insert to authenticated
  with check (store_id = (select private.current_store_id()) and created_by = (select auth.uid()) and status = 'draft' and (select private.store_can('vender')));

drop policy store_payouts_read on public.store_payouts;
create policy store_payouts_read on public.store_payouts for select to authenticated
  using ((select private.is_operator()) or (store_id = (select private.current_store_id()) and (select private.store_can('financeiro'))));

create or replace function public.set_store_staff_profile(p_user_id uuid, p_profile text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null or not (select private.is_store_admin()) then raise exception 'store admin access required' using errcode = '42501'; end if;
  if p_profile is not null and p_profile not in ('gerente', 'vendedor', 'caixa') then raise exception 'invalid profile' using errcode = '22023'; end if;
  update public.user_memberships set staff_profile = p_profile where user_id = p_user_id and store_id = v_store and role = 'store_staff';
  if not found then raise exception 'staff member not found' using errcode = 'P0002'; end if;
  update public.store_branch_access set staff_profile = p_profile where user_id = p_user_id and store_id = v_store;
end; $$;
revoke all on function public.set_store_staff_profile(uuid, text) from public, anon;
grant execute on function public.set_store_staff_profile(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Branches: extra stores a user can switch to. The membership row keeps holding the active store,
-- so every policy keeps using private.current_store_id() unchanged.
create table public.store_branch_access (
  user_id uuid not null references auth.users(id) on delete cascade,
  store_id uuid not null references public.stores(id),
  role text not null check (role in ('store_admin', 'store_staff')),
  staff_profile text check (staff_profile in ('gerente', 'vendedor', 'caixa')),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  primary key (user_id, store_id),
  check (staff_profile is null or role = 'store_staff')
);
alter table public.store_branch_access enable row level security;
revoke all on public.store_branch_access from anon, authenticated;
grant select on public.store_branch_access to authenticated;
create policy store_branch_access_read on public.store_branch_access for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_operator()));

create or replace function public.grant_branch_access(p_email text, p_store_id uuid, p_role text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_member public.user_memberships;
begin
  if not (select private.operator_can('settings')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_role not in ('store_admin', 'store_staff') then return 'invalid'; end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then return 'user_not_found'; end if;
  select * into v_member from public.user_memberships where user_id = v_user;
  if not found or v_member.role not in ('store_admin', 'store_staff') then return 'not_store_user'; end if;
  if not exists (select 1 from public.stores where id = p_store_id) then return 'invalid'; end if;
  -- The store the user already works in also becomes a branch link, so they can switch back.
  insert into public.store_branch_access (user_id, store_id, role, staff_profile, created_by)
  values (v_user, v_member.store_id, v_member.role, v_member.staff_profile, (select auth.uid())) on conflict (user_id, store_id) do nothing;
  insert into public.store_branch_access (user_id, store_id, role, created_by)
  values (v_user, p_store_id, p_role, (select auth.uid()))
  on conflict (user_id, store_id) do update set role = excluded.role, staff_profile = null;
  return 'ok';
end; $$;
revoke all on function public.grant_branch_access(text, uuid, text) from public, anon;
grant execute on function public.grant_branch_access(text, uuid, text) to authenticated;

create or replace function public.revoke_branch_access(p_user_id uuid, p_store_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('settings')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if exists (select 1 from public.user_memberships where user_id = p_user_id and store_id = p_store_id) then return 'active_store'; end if;
  delete from public.store_branch_access where user_id = p_user_id and store_id = p_store_id;
  return 'ok';
end; $$;
revoke all on function public.revoke_branch_access(uuid, uuid) from public, anon;
grant execute on function public.revoke_branch_access(uuid, uuid) to authenticated;

create or replace function public.my_branches()
returns table (store_id uuid, name text, role text, current boolean)
language sql stable security definer set search_path = '' as $$
  select b.store_id, s.name, b.role, b.store_id = m.store_id
  from public.store_branch_access b join public.stores s on s.id = b.store_id
  join public.user_memberships m on m.user_id = b.user_id
  where b.user_id = (select auth.uid()) and s.active and m.active and (select private.mfa_satisfied())
  order by s.name
$$;
revoke all on function public.my_branches() from public, anon;
grant execute on function public.my_branches() to authenticated;

create or replace function public.switch_store(p_store_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_link public.store_branch_access;
begin
  if not (select private.mfa_satisfied()) then raise exception 'mfa required' using errcode = '42501'; end if;
  select b.* into v_link from public.store_branch_access b join public.stores s on s.id = b.store_id
  where b.user_id = (select auth.uid()) and b.store_id = p_store_id and s.active;
  if not found then return 'not_allowed'; end if;
  update public.user_memberships set store_id = v_link.store_id, role = v_link.role, staff_profile = v_link.staff_profile
  where user_id = (select auth.uid()) and active and role in ('store_admin', 'store_staff');
  return case when found then 'ok' else 'not_allowed' end;
end; $$;
revoke all on function public.switch_store(uuid) from public, anon;
grant execute on function public.switch_store(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Customer passkeys (fingerprint / face unlock of the phone). The server verifies every WebAuthn
-- response; the database keeps the public key, the signature counter and single-use challenges.
create table public.customer_passkeys (
  id uuid primary key default gen_random_uuid(),
  cpf text not null check (cpf ~ '^[0-9]{11}$'),
  credential_id text not null unique check (credential_id ~ '^[A-Za-z0-9_-]{16,1024}$'),
  public_key text not null check (length(public_key) between 16 and 4096),
  counter bigint not null default 0 check (counter >= 0),
  transports text[] not null default '{}',
  device_name text check (device_name is null or length(device_name) <= 120),
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index customer_passkeys_cpf_idx on public.customer_passkeys (cpf);
create table public.webauthn_challenges (
  challenge text primary key check (challenge ~ '^[A-Za-z0-9_-]{16,256}$'),
  purpose text not null check (purpose in ('register', 'login')),
  cpf text check (cpf is null or cpf ~ '^[0-9]{11}$'),
  expires_at timestamptz not null default now() + interval '5 minutes'
);
alter table public.customer_passkeys enable row level security;
alter table public.webauthn_challenges enable row level security;
revoke all on public.customer_passkeys, public.webauthn_challenges from anon, authenticated;

-- Registration (customer signed in to the app).
create or replace function public.customer_passkey_begin(p_token text, p_challenge text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  delete from public.webauthn_challenges where expires_at < now();
  insert into public.webauthn_challenges (challenge, purpose, cpf) values (p_challenge, 'register', v_cpf);
  return jsonb_build_object('cpf', v_cpf, 'name', (select c.full_name from public.customers c where c.cpf = v_cpf order by c.created_at desc limit 1),
    'existing', coalesce((select jsonb_agg(credential_id) from public.customer_passkeys where cpf = v_cpf), '[]'::jsonb));
end; $$;
revoke all on function public.customer_passkey_begin(text, text) from public;
grant execute on function public.customer_passkey_begin(text, text) to anon, authenticated;

create or replace function public.customer_passkey_add(p_token text, p_challenge text, p_credential_id text, p_public_key text, p_counter bigint, p_transports text[], p_device text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return 'invalid_session'; end if;
  delete from public.webauthn_challenges where challenge = p_challenge and purpose = 'register' and cpf = v_cpf and expires_at > now();
  if not found then return 'expired'; end if;
  if (select count(*) from public.customer_passkeys where cpf = v_cpf) >= 5 then return 'too_many'; end if;
  insert into public.customer_passkeys (cpf, credential_id, public_key, counter, transports, device_name)
  values (v_cpf, p_credential_id, p_public_key, coalesce(p_counter, 0), coalesce(p_transports, '{}'), nullif(left(trim(coalesce(p_device, '')), 120), ''));
  return 'ok';
exception when unique_violation then return 'exists';
end; $$;
revoke all on function public.customer_passkey_add(text, text, text, text, bigint, text[], text) from public;
grant execute on function public.customer_passkey_add(text, text, text, text, bigint, text[], text) to anon, authenticated;

create or replace function public.customer_passkeys_list(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'device_name', device_name, 'created_at', created_at, 'last_used_at', last_used_at) order by created_at)
    from public.customer_passkeys where cpf = v_cpf), '[]'::jsonb);
end; $$;
revoke all on function public.customer_passkeys_list(text) from public;
grant execute on function public.customer_passkeys_list(text) to anon, authenticated;

create or replace function public.customer_passkey_remove(p_token text, p_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return 'invalid_session'; end if;
  delete from public.customer_passkeys where id = p_id and cpf = v_cpf;
  return case when found then 'ok' else 'not_found' end;
end; $$;
revoke all on function public.customer_passkey_remove(text, uuid) from public;
grant execute on function public.customer_passkey_remove(text, uuid) to anon, authenticated;

-- Sign-in (no session yet): service role only, called by /api/cliente/biometria after the server checks the request.
create or replace function public.passkey_login_challenge(p_challenge text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.webauthn_challenges where expires_at < now();
  insert into public.webauthn_challenges (challenge, purpose) values (p_challenge, 'login');
end; $$;
create or replace function public.passkey_lookup(p_credential_id text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('public_key', public_key, 'counter', counter, 'transports', transports)
  from public.customer_passkeys where credential_id = p_credential_id
$$;
create or replace function public.passkey_login(p_credential_id text, p_challenge text, p_counter bigint, p_token_hash text, p_user_agent text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_key public.customer_passkeys;
begin
  delete from public.webauthn_challenges where challenge = p_challenge and purpose = 'login' and expires_at > now();
  if not found then return 'expired'; end if;
  select * into v_key from public.customer_passkeys where credential_id = p_credential_id for update;
  if not found then return 'unknown'; end if;
  -- Counter must grow when the authenticator uses one (0 = authenticator without counter).
  if p_counter > 0 and p_counter <= v_key.counter then return 'replay'; end if;
  update public.customer_passkeys set counter = greatest(counter, p_counter), last_used_at = now() where id = v_key.id;
  insert into public.customer_sessions (cpf, token_hash, user_agent) values (v_key.cpf, p_token_hash, left(coalesce(p_user_agent, ''), 300));
  return 'ok';
end; $$;
revoke all on function public.passkey_login_challenge(text) from public, anon, authenticated;
revoke all on function public.passkey_lookup(text) from public, anon, authenticated;
revoke all on function public.passkey_login(text, text, bigint, text, text) from public, anon, authenticated;
grant execute on function public.passkey_login_challenge(text) to service_role;
grant execute on function public.passkey_lookup(text) to service_role;
grant execute on function public.passkey_login(text, text, bigint, text, text) to service_role;
