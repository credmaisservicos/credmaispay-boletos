-- Several units (stores) for the same owner, with one login.
--
-- Model: a unit is a store. user_memberships keeps the user's FIRST unit (unchanged, so existing stores,
-- sales, customers and contracts keep their ids and nothing is migrated). Extra units are links in
-- store_branch_access (role, profile and permissions per unit). The unit a request works on is explicit:
-- the server sends it in the x-active-store header and this migration resolves and checks it against the
-- user's access on every request (private.active_unit). Without the header the first unit is used, so
-- single-unit users and older clients behave as before. The persistent "switch store" (it rewrote the
-- membership) is removed: it made the unit a global per-account state shared by every open tab.
--
-- Billing is untouched: generate_monthly_fees already bills each ACTIVE store from its own creation date,
-- and a new unit is only created when the operator approves it, so a pending request never bills and an
-- existing store is never billed twice.
--
-- Rollback (see docs/multiple-units.md): the previous image keeps working on this schema; the new tables,
-- columns and functions are additive. Policies and helpers changed here are restored from the previous
-- migrations (current_store_id/is_store_admin/store_can: 202611010019 and 202611120176).

-- ---------------------------------------------------------------------------------------------
-- 1. Resolving the unit of the current request.

-- Unit asked for by the caller (header set by the server). Anything that is not a uuid counts as "none".
create function private.requested_store_id()
returns uuid language plpgsql stable set search_path = '' as $$
declare v text;
begin
  begin
    v := (nullif(current_setting('request.headers', true), '')::json) ->> 'x-active-store';
  exception when others then
    return null;
  end;
  if v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return v::uuid; end if;
  return null;
end; $$;

-- The unit the caller works on in this request, with the role, profile and permissions THEY have in it.
-- The requested unit must be the user's first unit or one of their links, active, with MFA satisfied.
-- No header: the first unit. A header naming a unit the user cannot use returns no row (never a fallback).
create function private.active_unit()
returns table (store_id uuid, role text, staff_profile text, staff_permissions jsonb)
language sql stable security definer set search_path = '' as $$
  with req as (select private.requested_store_id() as id),
  me as (
    select m.* from public.user_memberships m
    where m.user_id = (select auth.uid()) and m.active and m.role in ('store_admin', 'store_staff')
      and (select private.mfa_satisfied())
  )
  select m.store_id, m.role, m.staff_profile, m.staff_permissions
  from me m cross join req r
  where (r.id is null or r.id = m.store_id)
    and exists (select 1 from public.stores s where s.id = m.store_id and s.active)
  union all
  select l.store_id, l.role, l.staff_profile, l.staff_permissions
  from me m cross join req r
  join public.store_branch_access l on l.user_id = m.user_id and l.store_id = r.id
  join public.stores s on s.id = l.store_id and s.active
  where r.id is not null and r.id is distinct from m.store_id
  limit 1
$$;

-- Role of the caller in ONE named unit, whatever unit the request is on (null = no access).
-- Used where the unit is part of the data (storage paths), never where a cookie or header would decide.
create function private.unit_role(p_store text)
returns text language sql stable security definer set search_path = '' as $$
  select x.role from (
    select m.role from public.user_memberships m
    where m.user_id = (select auth.uid()) and m.active and m.role in ('store_admin', 'store_staff')
      and m.store_id::text = p_store
    union all
    select l.role from public.store_branch_access l
    join public.user_memberships m on m.user_id = l.user_id and m.active and m.role in ('store_admin', 'store_staff')
    where l.user_id = (select auth.uid()) and l.store_id::text = p_store and l.store_id is distinct from m.store_id
  ) x
  where (select private.mfa_satisfied())
    and exists (select 1 from public.stores s where s.id::text = p_store and s.active)
  limit 1
$$;

create or replace function private.current_store_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select u.store_id from private.active_unit() u limit 1
$$;

create or replace function private.is_store_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select u.role = 'store_admin' from private.active_unit() u limit 1), false)
$$;

-- Same rule as storeCan() in src/lib/store/permissions.ts, now for the profile the user has in the active unit.
create or replace function private.store_can(p_capability text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when u.role = 'store_admin' then true
      when u.role = 'store_staff' then coalesce((u.staff_permissions ->> p_capability)::boolean,
        p_capability in ('vender', 'financeiro', 'vendas_sensiveis', 'consultas', 'clientes', 'produtos')
        and case coalesce(u.staff_profile, 'gerente')
          when 'gerente' then true
          when 'vendedor' then p_capability <> 'financeiro'
          when 'caixa' then p_capability <> 'vender'
          else false end)
      else false end
    from private.active_unit() u limit 1), false)
$$;

revoke all on function private.requested_store_id() from public, anon;
revoke all on function private.active_unit() from public, anon;
revoke all on function private.unit_role(text) from public, anon;
grant execute on function private.requested_store_id() to authenticated;
grant execute on function private.active_unit() to authenticated;
grant execute on function private.unit_role(text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. The persistent switch is gone; the new panel picks the unit per request.
drop function public.switch_store(uuid);
drop function public.my_branches();

-- ---------------------------------------------------------------------------------------------
-- 3. Storage: the unit is the first folder of the path, so access follows the user's access to THAT unit
-- (not the header: storage requests may arrive without it). Documents still require the application to
-- belong to the same unit as the path.
-- Is the application open for documents, in the unit named by the path, for this user? Checked here (not through the
-- caller's RLS, which looks at the request's unit) so uploads work in every unit the user may use.
create function private.unit_application_open(p_store text, p_application text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.applications a join public.stores s on s.id = a.store_id
    where a.id::text = p_application and a.store_id::text = p_store and a.status in ('draft', 'needs_information')
      and (select private.unit_role(p_store)) is not null
      and ((select private.unit_role(p_store)) = 'store_admin' or not s.staff_sees_own_only or a.created_by = (select auth.uid())))
$$;
revoke all on function private.unit_application_open(text, text) from public, anon;
grant execute on function private.unit_application_open(text, text) to authenticated;

drop policy application_documents_storage_read on storage.objects;
create policy application_documents_storage_read on storage.objects for select to authenticated
  using (
    bucket_id = 'application-documents'
    and (select private.unit_application_open(split_part(name, '/', 1), split_part(name, '/', 2)))
    and not exists (select 1 from public.application_documents d where d.object_path = name)
  );
drop policy application_documents_storage_insert on storage.objects;
create policy application_documents_storage_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'application-documents'
    and (select private.unit_application_open(split_part(name, '/', 1), split_part(name, '/', 2)))
  );
drop policy application_documents_storage_delete on storage.objects;
create policy application_documents_storage_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'application-documents'
    and (select private.unit_application_open(split_part(name, '/', 1), split_part(name, '/', 2)))
    and not exists (select 1 from public.application_documents d where d.object_path = name)
  );

drop policy store_logos_read on storage.objects;
create policy store_logos_read on storage.objects for select to authenticated
  using (bucket_id = 'store-logos' and ((select private.is_operator()) or (select private.unit_role((storage.foldername(name))[1])) is not null));
drop policy store_logos_insert on storage.objects;
create policy store_logos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'store-logos' and (select private.unit_role((storage.foldername(name))[1])) = 'store_admin');
drop policy store_logos_delete on storage.objects;
create policy store_logos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'store-logos' and (select private.unit_role((storage.foldername(name))[1])) = 'store_admin');

drop policy counter_signatures_insert on storage.objects;
create policy counter_signatures_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'counter-signatures' and (select private.unit_role((storage.foldername(name))[1])) is not null);
drop policy counter_signatures_read on storage.objects;
create policy counter_signatures_read on storage.objects for select to authenticated
  using (bucket_id = 'counter-signatures' and ((select private.is_operator()) or (select private.unit_role((storage.foldername(name))[1])) is not null));

drop policy product_photos_read on storage.objects;
create policy product_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'product-photos' and ((select private.is_operator()) or (select private.unit_role((storage.foldername(name))[1])) is not null));
drop policy product_photos_insert on storage.objects;
create policy product_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'product-photos' and (select private.unit_role((storage.foldername(name))[1])) = 'store_admin');
drop policy product_photos_update on storage.objects;
create policy product_photos_update on storage.objects for update to authenticated
  using (bucket_id = 'product-photos' and (select private.unit_role((storage.foldername(name))[1])) = 'store_admin')
  with check (bucket_id = 'product-photos' and (select private.unit_role((storage.foldername(name))[1])) = 'store_admin');
drop policy product_photos_delete on storage.objects;
create policy product_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'product-photos' and (select private.unit_role((storage.foldername(name))[1])) = 'store_admin');

-- ---------------------------------------------------------------------------------------------
drop policy upload_sessions_store_read on public.upload_sessions;
create policy upload_sessions_store_read on public.upload_sessions for select to authenticated using ((select private.unit_role(store_id::text)) is not null);
drop policy upload_session_files_store_read on public.upload_session_files;
create policy upload_session_files_store_read on public.upload_session_files for select to authenticated using ((select private.unit_role(store_id::text)) is not null);

-- 4. Every link change is audited, whoever makes it (operator RPCs, unit approval, future paths).
create function private.audit_unit_access()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_row public.store_branch_access := case when tg_op = 'DELETE' then old else new end;
begin
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_row.store_id, (select auth.uid()), 'store.unit_access_' || lower(tg_op),
    jsonb_build_object('target_user_id', v_row.user_id, 'role', v_row.role, 'staff_profile', v_row.staff_profile));
  return null;
end; $$;
revoke all on function private.audit_unit_access() from public, anon, authenticated;
create trigger store_branch_access_audit after insert or update or delete on public.store_branch_access
  for each row execute function private.audit_unit_access();

-- Notifications of a unit also reach the people linked to it (their first unit is elsewhere, so the
-- per-membership inserts never covered them). Statement level: one copy per event, never duplicated.
create function private.copy_notifications_to_unit_links()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Copies are made with this flag set, so they do not fire the trigger again (trigger depth cannot be used: the
  -- original rows are often inserted by other triggers).
  if coalesce(current_setting('app.unit_copy', true), '') = '1' then return null; end if;
  perform set_config('app.unit_copy', '1', true);
  insert into public.user_notifications (user_id, store_id, application_id, event_type, href, details)
  select distinct on (l.user_id, n.store_id, n.application_id, n.event_type)
    l.user_id, n.store_id, n.application_id, n.event_type, n.href, n.details
  from new_rows n
  join public.user_memberships mn on mn.user_id = n.user_id and mn.role in ('store_admin', 'store_staff')
  join public.store_branch_access l on l.store_id = n.store_id
  join public.user_memberships ml on ml.user_id = l.user_id and ml.active and ml.role in ('store_admin', 'store_staff')
    and ml.store_id is distinct from n.store_id
  where not exists (
    select 1 from new_rows x
    where x.user_id = l.user_id and x.store_id = n.store_id and x.application_id = n.application_id and x.event_type = n.event_type)
  order by l.user_id, n.store_id, n.application_id, n.event_type;
  perform set_config('app.unit_copy', '', true);
  return null;
end; $$;
revoke all on function private.copy_notifications_to_unit_links() from public, anon, authenticated;
create trigger user_notifications_unit_links after insert on public.user_notifications
  referencing new table as new_rows for each statement execute function private.copy_notifications_to_unit_links();

create or replace function private.notify_store(p_store_id uuid, p_event text, p_href text, p_application_id uuid, p_details jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.user_notifications (user_id, store_id, application_id, event_type, href, details)
  select u.user_id, p_store_id, p_application_id, p_event, p_href, coalesce(p_details, '{}'::jsonb)
  from (
    select m.user_id from public.user_memberships m where m.store_id = p_store_id and m.active and m.role in ('store_admin', 'store_staff')
    union
    select l.user_id from public.store_branch_access l
    join public.user_memberships m on m.user_id = l.user_id and m.active and m.role in ('store_admin', 'store_staff')
    where l.store_id = p_store_id
  ) u
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Adding a unit: the owner files a request in the same review queue as a new store; the operator
-- approves it, and only then the store exists (and bills, from its own creation date, with the same
-- setup, monthly fee and trial rules as any store).
alter table public.store_signup_requests drop constraint store_signup_requests_origin_check;
alter table public.store_signup_requests add constraint store_signup_requests_origin_check check (origin in ('link', 'site', 'revision', 'unit'));
alter table public.store_signup_requests add column owner_user_id uuid references auth.users(id);
alter table public.store_signup_requests add constraint store_signup_requests_unit_owner check ((origin = 'unit') = (owner_user_id is not null));
create index store_signup_requests_owner_idx on public.store_signup_requests (owner_user_id, submitted_at desc) where owner_user_id is not null;

-- A reanalysis of a refused unit request stays a unit request (same owner); a correction link would invite a new
-- login, which never applies to an owner who already has one.
create function private.keep_unit_request_origin()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_parent public.store_signup_requests;
begin
  select * into v_parent from public.store_signup_requests where id = new.parent_request_id;
  if found and v_parent.origin = 'unit' then
    new.origin := 'unit'; new.owner_user_id := v_parent.owner_user_id; new.invite_id := null;
  end if;
  return new;
end; $$;
create trigger store_signup_requests_keep_unit before insert on public.store_signup_requests
  for each row when (new.parent_request_id is not null) execute function private.keep_unit_request_origin();
create function private.refuse_unit_correction_invite()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.store_signup_requests r where r.id = new.parent_request_id and r.origin = 'unit') then
    raise exception 'unit requests are corrected by the owner' using errcode = '22023';
  end if;
  return new;
end; $$;
create trigger store_signup_invites_no_unit_correction before insert on public.store_signup_invites
  for each row when (new.parent_request_id is not null) execute function private.refuse_unit_correction_invite();
revoke all on function private.keep_unit_request_origin(), private.refuse_unit_correction_invite() from public, anon, authenticated;

-- Is the user an administrator of at least one unit? (the owner of the account)
create function private.is_unit_owner(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_memberships m
    where m.user_id = p_user and m.active and m.role in ('store_admin', 'store_staff')
      and (m.role = 'store_admin' or exists (select 1 from public.store_branch_access l where l.user_id = m.user_id and l.role = 'store_admin' and l.store_id is distinct from m.store_id)))
$$;
revoke all on function private.is_unit_owner(uuid) from public, anon, authenticated;

-- Does the user administer this store? (used to let a registration document be shared inside the same owner)
create function private.owner_has_unit(p_user uuid, p_store uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_memberships m where m.user_id = p_user and m.store_id = p_store and m.role = 'store_admin' and m.active)
    or exists (select 1 from public.store_branch_access l join public.user_memberships m on m.user_id = l.user_id and m.active
      where l.user_id = p_user and l.store_id = p_store and l.role = 'store_admin' and l.store_id is distinct from m.store_id)
$$;
revoke all on function private.owner_has_unit(uuid, uuid) from public, anon, authenticated;

-- Do two stores have the same owner? The owner of the request, or an administrator of the store being registered.
create function private.same_owner(p_store uuid, p_other uuid, p_owner uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select (p_owner is not null and private.owner_has_unit(p_owner, p_other))
    or exists (
      select 1 from (
        select m.user_id from public.user_memberships m where m.store_id = p_store and m.role = 'store_admin' and m.active
        union
        select l.user_id from public.store_branch_access l where l.store_id = p_store and l.role = 'store_admin') u
      where private.owner_has_unit(u.user_id, p_other))
$$;
revoke all on function private.same_owner(uuid, uuid, uuid) from public, anon, authenticated;

-- Same registration rules as before. New optional owner: a document already registered by a store that
-- the SAME owner administers may be reused (one company, several physical units); a document of anyone
-- else's store is still refused, so knowing a CNPJ/CPF never links a third party's store.
drop function private.apply_store_registration(uuid, jsonb);
create function private.apply_store_registration(p_store_id uuid, p jsonb, p_owner uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_type text := coalesce(p ->> 'person_type', 'pj');
  v_cnpj text := nullif(upper(regexp_replace(coalesce(p ->> 'cnpj', ''), '[^0-9A-Za-z]', '', 'g')), '');
  v_owner text := nullif(regexp_replace(coalesce(p ->> 'owner_cpf', ''), '\D', '', 'g'), '');
  v_resp_cpf text := nullif(regexp_replace(coalesce(p ->> 'responsible_cpf', ''), '\D', '', 'g'), '');
  v_text text;
begin
  if v_type not in ('pj', 'pf') then raise exception 'invalid person type' using errcode = '22023'; end if;
  if v_type = 'pj' and (v_cnpj is null or not private.valid_cnpj(v_cnpj)) then raise exception 'invalid cnpj' using errcode = '22023'; end if;
  if v_type = 'pf' and (v_owner is null or not private.valid_cpf(v_owner)) then raise exception 'invalid cpf' using errcode = '22023'; end if;
  if v_resp_cpf is not null and not private.valid_cpf(v_resp_cpf) then raise exception 'invalid responsible cpf' using errcode = '22023'; end if;
  if v_type = 'pj' and exists (select 1 from public.stores s where s.cnpj = v_cnpj and s.id <> p_store_id
      and not private.same_owner(p_store_id, s.id, p_owner)) then raise exception 'cnpj already registered' using errcode = '23505'; end if;
  if v_type = 'pf' and exists (select 1 from public.stores s where s.owner_cpf = v_owner and s.person_type = 'pf' and s.id <> p_store_id
      and not private.same_owner(p_store_id, s.id, p_owner)) then raise exception 'cpf already registered' using errcode = '23505'; end if;
  foreach v_text in array array['legal_name', 'segment', 'responsible_name', 'responsible_phone', 'phone', 'email', 'postal_code', 'address_line', 'address_number', 'neighborhood', 'city', 'state'] loop
    if nullif(trim(coalesce(p ->> v_text, '')), '') is null then raise exception 'missing %', v_text using errcode = '22023'; end if;
  end loop;
  update public.stores set
    name = trim(coalesce(nullif(trim(p ->> 'name'), ''), name)),
    person_type = v_type,
    cnpj = case when v_type = 'pj' then v_cnpj end,
    owner_cpf = case when v_type = 'pf' then v_owner end,
    legal_name = left(trim(p ->> 'legal_name'), 180),
    segment = p ->> 'segment',
    segment_other = case when p ->> 'segment' = 'outro' then nullif(left(trim(coalesce(p ->> 'segment_other', '')), 80), '') end,
    state_registration = nullif(left(trim(coalesce(p ->> 'state_registration', '')), 30), ''),
    opening_date = nullif(p ->> 'opening_date', '')::date,
    monthly_revenue_cents = nullif(p ->> 'monthly_revenue_cents', '')::bigint,
    responsible_name = trim(p ->> 'responsible_name'),
    responsible_cpf = coalesce(v_resp_cpf, case when v_type = 'pf' then v_owner end),
    responsible_phone = regexp_replace(p ->> 'responsible_phone', '\D', '', 'g'),
    responsible_email = nullif(lower(trim(coalesce(p ->> 'responsible_email', ''))), ''),
    phone = left(trim(p ->> 'phone'), 30),
    whatsapp = nullif(regexp_replace(coalesce(p ->> 'whatsapp', ''), '\D', '', 'g'), ''),
    email = lower(trim(p ->> 'email')),
    website = nullif(left(trim(coalesce(p ->> 'website', '')), 160), ''),
    postal_code = regexp_replace(p ->> 'postal_code', '\D', '', 'g'),
    address_line = left(trim(p ->> 'address_line'), 180),
    address_number = left(trim(p ->> 'address_number'), 30),
    address_complement = nullif(left(trim(coalesce(p ->> 'address_complement', '')), 100), ''),
    neighborhood = left(trim(p ->> 'neighborhood'), 100),
    city = left(trim(p ->> 'city'), 100),
    state = upper(trim(p ->> 'state'))
  where id = p_store_id;
end; $$;
revoke all on function private.apply_store_registration(uuid, jsonb, uuid) from public;

-- The account owner files the request for another unit. The e-mail of the responsible person is always
-- the owner's own login (no new login is created and nobody else receives access). A repeated send of the
-- same address is a no-op; at most 10 requests wait for review per owner.
create function public.submit_unit_signup(p_data jsonb)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_email text;
  v_data jsonb;
  v_document text;
  v_id uuid;
  v_from text;
begin
  if v_user is null or not (select private.is_store_admin()) then raise exception 'store admin access required' using errcode = '42501'; end if;
  select lower(u.email) into v_email from auth.users u where u.id = v_user;
  if v_email is null then raise exception 'store admin access required' using errcode = '42501'; end if;
  if jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text) > 20000
    or length(trim(coalesce(p_data ->> 'name', ''))) not between 2 and 120 then
    raise exception 'invalid data' using errcode = '22023';
  end if;
  select s.name into v_from from public.stores s where s.id = (select private.current_store_id());
  v_data := (p_data - 'cnpj_card_object_path' - 'owner_request') || jsonb_build_object(
    'responsible_email', v_email, 'cnpj_card_object_path', '', 'unit_of', coalesce(v_from, ''));
  if not private.valid_store_signup_identity(v_data) then raise exception 'invalid identity' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('store_unit_signup'), hashtext(v_user::text));
  if (select count(*) from public.store_signup_requests r where r.owner_user_id = v_user and r.status in ('pending', 'needs_correction')) >= 10 then
    raise exception 'too many pending units' using errcode = '22023';
  end if;
  v_document := upper(regexp_replace(coalesce(nullif(v_data ->> 'cnpj', ''), nullif(v_data ->> 'owner_cpf', '')), '[^0-9A-Za-z]', '', 'g'));
  -- Same document waiting or approved for someone else (or for this owner and the same address): refused. An approved
  -- request whose store this owner administers does not count against them (one company, several units).
  if v_document is not null and exists (
      select 1 from public.store_signup_requests r
      where r.status in ('pending', 'approved', 'needs_correction')
        and upper(regexp_replace(coalesce(nullif(r.data ->> 'cnpj', ''), nullif(r.data ->> 'owner_cpf', ''), ''), '[^0-9A-Za-z]', '', 'g')) = v_document
        and not (r.status = 'approved' and r.store_id is not null and private.owner_has_unit(v_user, r.store_id)
          and not (coalesce(r.data ->> 'postal_code', '') = coalesce(v_data ->> 'postal_code', '')
            and coalesce(r.data ->> 'address_number', '') = coalesce(v_data ->> 'address_number', '')))
        and (r.owner_user_id is distinct from v_user or r.status = 'approved'
          or (coalesce(r.data ->> 'postal_code', '') = coalesce(v_data ->> 'postal_code', '')
            and coalesce(r.data ->> 'address_number', '') = coalesce(v_data ->> 'address_number', '')))) then
    raise exception 'already submitted' using errcode = '22023';
  end if;
  insert into public.store_signup_requests (invite_id, data, origin, owner_user_id) values (null, v_data, 'unit', v_user) returning id into v_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values ((select private.current_store_id()), v_user, 'store.unit_requested', jsonb_build_object('request_id', v_id, 'name', v_data ->> 'name'));
  perform private.notify_operator_admins(null, null, null, 'store.signup_submitted', '/operador/lojas/cadastros',
    jsonb_build_object('name', v_data ->> 'name', 'origin', 'unit'));
  return v_id;
end; $$;
revoke all on function public.submit_unit_signup(jsonb) from public, anon;
grant execute on function public.submit_unit_signup(jsonb) to authenticated;

-- Approval: same as before, plus the owner link for unit requests (no invite, no second login).
create or replace function public.approve_store_signup(p_request_id uuid, p_slug text)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_request public.store_signup_requests; v_id uuid; v_slug text := lower(trim(coalesce(p_slug, '')));
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_request from public.store_signup_requests where id = p_request_id for update;
  if not found or v_request.status <> 'pending' then raise exception 'request not pending' using errcode = '22023'; end if;
  if v_slug !~ '^[a-z0-9-]{2,120}$' then raise exception 'invalid slug' using errcode = '22023'; end if;
  if v_request.owner_user_id is not null and not private.is_unit_owner(v_request.owner_user_id) then
    raise exception 'owner not eligible' using errcode = '22023';
  end if;
  insert into public.stores (name, slug) values (trim(v_request.data ->> 'name'), v_slug) returning id into v_id;
  perform private.apply_store_registration(v_id, v_request.data, v_request.owner_user_id);
  update public.store_signup_requests set status = 'approved', reviewed_by = (select auth.uid()), reviewed_at = now(), store_id = v_id
  where id = p_request_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_id, (select auth.uid()), 'store.created', jsonb_build_object('complete', true, 'signup_request_id', p_request_id, 'unit_of_owner', v_request.owner_user_id));
  if v_request.owner_user_id is not null then
    insert into public.store_branch_access (user_id, store_id, role, created_by)
    values (v_request.owner_user_id, v_id, 'store_admin', (select auth.uid()));
  end if;
  return v_id;
end; $$;

-- ---------------------------------------------------------------------------------------------
-- 6. What the owner sees in "Minhas unidades". Billing detail only for administrators of the unit.
create function public.my_units()
returns table (store_id uuid, name text, city text, state text, role text, is_first boolean, active boolean,
  blocked boolean, billing text, billing_start date, open_fees integer, overdue_fees integer)
language sql stable security definer set search_path = '' as $$
  with me as (
    select m.user_id, m.store_id, m.role from public.user_memberships m
    where m.user_id = (select auth.uid()) and m.active and m.role in ('store_admin', 'store_staff') and (select private.mfa_satisfied())
  ),
  mine as (
    select m.store_id, m.role, true as is_first from me m
    union all
    select l.store_id, l.role, false from public.store_branch_access l join me m on m.user_id = l.user_id
    where l.store_id is distinct from m.store_id
  ),
  today as (select (now() at time zone 'America/Sao_Paulo')::date as d)
  select s.id, s.name, s.city, s.state, x.role, x.is_first, s.active,
    case when x.role = 'store_admin' then private.store_is_blocked(s.id) end,
    case when x.role <> 'store_admin' then null
      when private.store_is_blocked(s.id) then 'blocked'
      when f.overdue_n > 0 then 'overdue'
      when f.open_n > 0 then 'open'
      when s.billing_start_on > t.d then 'trial'
      else 'ok' end,
    case when x.role = 'store_admin' then s.billing_start_on end,
    case when x.role = 'store_admin' then f.open_n end,
    case when x.role = 'store_admin' then f.overdue_n end
  from mine x
  join public.stores s on s.id = x.store_id
  cross join today t
  cross join lateral (
    select count(*) filter (where sf.status = 'open')::integer as open_n,
           count(*) filter (where sf.status = 'open' and sf.due_on < t.d)::integer as overdue_n
    from public.store_fees sf where sf.store_id = s.id) f
  order by x.is_first desc, s.name
$$;
revoke all on function public.my_units() from public, anon;
grant execute on function public.my_units() to authenticated;

-- Requests of the owner that are not a unit yet (waiting or refused).
create function public.my_unit_requests()
returns table (id uuid, name text, city text, state text, status text, reason text, submitted_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.data ->> 'name', r.data ->> 'city', r.data ->> 'state', r.status, r.reason, r.submitted_at
  from public.store_signup_requests r
  where r.owner_user_id = (select auth.uid()) and r.status in ('pending', 'needs_correction', 'rejected')
    and (select private.mfa_satisfied())
  order by r.submitted_at desc limit 20
$$;
revoke all on function public.my_unit_requests() from public, anon;
grant execute on function public.my_unit_requests() to authenticated;

-- What the server needs to know about the request: the unit it works on (null when the unit named by the
-- request is not usable) and how many units the account has. One row for every active store user.
create function public.current_unit()
returns table (store_id uuid, role text, staff_profile text, staff_permissions jsonb, units integer)
language sql stable security definer set search_path = '' as $$
  select u.store_id, u.role, u.staff_profile, u.staff_permissions, n.units
  from public.user_memberships m
  left join private.active_unit() u on true
  cross join lateral (
    select 1 + count(*)::integer as units from public.store_branch_access l
    where l.user_id = m.user_id and l.store_id is distinct from m.store_id) n
  where m.user_id = (select auth.uid()) and m.active and m.role in ('store_admin', 'store_staff')
$$;
revoke all on function public.current_unit() from public, anon;
grant execute on function public.current_unit() to authenticated;
