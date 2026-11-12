-- Store staff permissions: the profile (gerente, vendedor, caixa) stays the starting point and the
-- store admin turns single permissions on or off per staff member. staff_permissions keeps only the
-- adjustments ({"capability": true|false}); a missing key means "profile default".
--
-- vender and financeiro keep their profile defaults. The four new capabilities are checked together
-- with the base check each action already had (never instead of it), so they default to true for every
-- profile and empty adjustments reproduce exactly what each profile can do today:
--   vendas_sensiveis: cancel a request and complete a sale (with vender), charge the entry (server, with
--                     vender) and request a sale cancellation (any staff today).
--   consultas:        paid bureau consultation (with vender) and balance top-up (with financeiro).
--   clientes:         edit, archive and import customers and references (with vender); CSV export (with
--                     vender and financeiro, server route).
--   produtos:         stock movements (with vender) and price tags (any staff today, page check).
-- Catalog editing stays with the store admin: an adjustment can take an action away, never add one
-- beyond the base capability.

alter table public.user_memberships add column staff_permissions jsonb not null default '{}'::jsonb;
alter table public.user_memberships add constraint user_memberships_staff_permissions_valid check (
  jsonb_typeof(staff_permissions) = 'object'
  and (staff_permissions - array['vender', 'financeiro', 'vendas_sensiveis', 'consultas', 'clientes', 'produtos']) = '{}'::jsonb
  and not jsonb_path_exists(staff_permissions, '$.* ? (@.type() != "boolean")'));

-- Branch links keep their own adjustments, so switching stores never carries permissions across stores.
alter table public.store_branch_access add column staff_permissions jsonb not null default '{}'::jsonb;
alter table public.store_branch_access add constraint store_branch_access_staff_permissions_valid check (
  jsonb_typeof(staff_permissions) = 'object'
  and (staff_permissions - array['vender', 'financeiro', 'vendas_sensiveis', 'consultas', 'clientes', 'produtos']) = '{}'::jsonb
  and not jsonb_path_exists(staff_permissions, '$.* ? (@.type() != "boolean")'));

-- Same rule as storeCan() in src/lib/store/permissions.ts.
create or replace function private.store_can(p_capability text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when m.role = 'store_admin' then true
      when m.role = 'store_staff' then coalesce((m.staff_permissions ->> p_capability)::boolean,
        p_capability in ('vender', 'financeiro', 'vendas_sensiveis', 'consultas', 'clientes', 'produtos')
        and case coalesce(m.staff_profile, 'gerente')
          when 'gerente' then true
          when 'vendedor' then p_capability <> 'financeiro'
          when 'caixa' then p_capability <> 'vender'
          else false end)
      else false end
    from public.user_memberships m
    where m.user_id = (select auth.uid()) and m.active and m.store_id = (select private.current_store_id())), false)
$$;
revoke all on function private.store_can(text) from public, anon;
grant execute on function private.store_can(text) to authenticated;

-- Store admin sets the adjustments of a staff member of their own store ('{}' = back to the profile).
create function public.set_store_staff_permissions(p_user_id uuid, p_permissions jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null or not (select private.is_store_admin()) then raise exception 'store admin access required' using errcode = '42501'; end if;
  if p_user_id is null or p_user_id = (select auth.uid()) then raise exception 'cannot change own access' using errcode = '22023'; end if;
  if p_permissions is null or jsonb_typeof(p_permissions) <> 'object'
    or (p_permissions - array['vender', 'financeiro', 'vendas_sensiveis', 'consultas', 'clientes', 'produtos']) <> '{}'::jsonb
    or jsonb_path_exists(p_permissions, '$.* ? (@.type() != "boolean")') then
    raise exception 'invalid permissions' using errcode = '22023';
  end if;
  update public.user_memberships set staff_permissions = p_permissions
  where user_id = p_user_id and store_id = v_store and role = 'store_staff';
  if not found then raise exception 'staff member not found' using errcode = 'P0002'; end if;
  update public.store_branch_access set staff_permissions = p_permissions where user_id = p_user_id and store_id = v_store;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'store.member_permissions_changed',
    jsonb_build_object('target_user_id', p_user_id, 'permissions', p_permissions, 'by', 'store_admin'));
end; $$;
revoke all on function public.set_store_staff_permissions(uuid, jsonb) from public, anon;
grant execute on function public.set_store_staff_permissions(uuid, jsonb) to authenticated;

-- Branches: same as 202611010051, now also copying the adjustments of the store being linked/switched to.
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
  insert into public.store_branch_access (user_id, store_id, role, staff_profile, staff_permissions, created_by)
  values (v_user, v_member.store_id, v_member.role, v_member.staff_profile, v_member.staff_permissions, (select auth.uid())) on conflict (user_id, store_id) do nothing;
  insert into public.store_branch_access (user_id, store_id, role, created_by)
  values (v_user, p_store_id, p_role, (select auth.uid()))
  on conflict (user_id, store_id) do update set role = excluded.role, staff_profile = null, staff_permissions = '{}'::jsonb;
  return 'ok';
end; $$;
revoke all on function public.grant_branch_access(text, uuid, text) from public, anon;
grant execute on function public.grant_branch_access(text, uuid, text) to authenticated;

create or replace function public.switch_store(p_store_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_link public.store_branch_access;
begin
  if not (select private.mfa_satisfied()) then raise exception 'mfa required' using errcode = '42501'; end if;
  select b.* into v_link from public.store_branch_access b join public.stores s on s.id = b.store_id
  where b.user_id = (select auth.uid()) and b.store_id = p_store_id and s.active;
  if not found then return 'not_allowed'; end if;
  update public.user_memberships set store_id = v_link.store_id, role = v_link.role, staff_profile = v_link.staff_profile,
    staff_permissions = v_link.staff_permissions
  where user_id = (select auth.uid()) and active and role in ('store_admin', 'store_staff');
  return case when found then 'ok' else 'not_allowed' end;
end; $$;
revoke all on function public.switch_store(uuid) from public, anon;
grant execute on function public.switch_store(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Guarded actions. Each original function moves to the private schema unchanged (it keeps its own
-- checks, including the base capability) and a public wrapper with the same signature adds the new
-- capability check first. Operators keep their existing access where the original allows it.
-- complete_sale and cancel_application now also check vender here (before, only the server action did).

-- vendas_sensiveis ----------------------------------------------------------------------------
alter function public.complete_sale(uuid, date) set schema private;
revoke all on function private.complete_sale(uuid, date) from public, anon, authenticated, service_role;
create function public.complete_sale(p_application_id uuid, p_first_due_on date)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if not ((select private.store_can('vender')) and (select private.store_can('vendas_sensiveis'))) then
    raise exception 'store permission required' using errcode = '42501';
  end if;
  return private.complete_sale(p_application_id, p_first_due_on);
end; $$;
revoke all on function public.complete_sale(uuid, date) from public, anon;
grant execute on function public.complete_sale(uuid, date) to authenticated;

alter function public.cancel_application(uuid, text) set schema private;
revoke all on function private.cancel_application(uuid, text) from public, anon, authenticated, service_role;
create function public.cancel_application(p_application_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) and not ((select private.store_can('vender')) and (select private.store_can('vendas_sensiveis'))) then
    raise exception 'store permission required' using errcode = '42501';
  end if;
  perform private.cancel_application(p_application_id, p_reason);
end; $$;
revoke all on function public.cancel_application(uuid, text) from public, anon;
grant execute on function public.cancel_application(uuid, text) to authenticated;

alter function public.request_sale_cancellation(uuid, text, text) set schema private;
revoke all on function private.request_sale_cancellation(uuid, text, text) from public, anon, authenticated, service_role;
create function public.request_sale_cancellation(p_sale_id uuid, p_kind text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.store_can('vendas_sensiveis')) then raise exception 'store permission required' using errcode = '42501'; end if;
  perform private.request_sale_cancellation(p_sale_id, p_kind, p_reason);
end; $$;
revoke all on function public.request_sale_cancellation(uuid, text, text) from public, anon;
grant execute on function public.request_sale_cancellation(uuid, text, text) to authenticated;
-- The entry Pix is created by the server with the secret key after the session check (no store RPC).

-- consultas -----------------------------------------------------------------------------------
alter function public.start_store_consultation(text, text[], text, boolean, boolean) set schema private;
revoke all on function private.start_store_consultation(text, text[], text, boolean, boolean) from public, anon, authenticated, service_role;
create function public.start_store_consultation(p_document text, p_items text[], p_cep text, p_consent boolean, p_fresh boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.store_can('consultas')) then raise exception 'store access required' using errcode = '42501'; end if;
  return private.start_store_consultation(p_document, p_items, p_cep, p_consent, p_fresh);
end; $$;
revoke all on function public.start_store_consultation(text, text[], text, boolean, boolean) from public, anon;
grant execute on function public.start_store_consultation(text, text[], text, boolean, boolean) to authenticated;

alter function public.create_store_credit_topup(bigint) set schema private;
revoke all on function private.create_store_credit_topup(bigint) from public, anon, authenticated, service_role;
create function public.create_store_credit_topup(p_amount_cents bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.store_can('consultas')) then raise exception 'store access required' using errcode = '42501'; end if;
  return private.create_store_credit_topup(p_amount_cents);
end; $$;
revoke all on function public.create_store_credit_topup(bigint) from public, anon;
grant execute on function public.create_store_credit_topup(bigint) to authenticated;

-- clientes ------------------------------------------------------------------------------------
alter function public.save_customer_registration(uuid, uuid, jsonb) set schema private;
revoke all on function private.save_customer_registration(uuid, uuid, jsonb) from public, anon, authenticated, service_role;
create function public.save_customer_registration(p_id uuid, p_store_id uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) and not (select private.store_can('clientes')) then
    raise exception 'customer access denied' using errcode = '42501';
  end if;
  return private.save_customer_registration(p_id, p_store_id, p_data);
end; $$;
revoke all on function public.save_customer_registration(uuid, uuid, jsonb) from public, anon;
grant execute on function public.save_customer_registration(uuid, uuid, jsonb) to authenticated;

alter function public.manage_customer_registration(uuid, text) set schema private;
revoke all on function private.manage_customer_registration(uuid, text) from public, anon, authenticated, service_role;
create function public.manage_customer_registration(p_id uuid, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) and not (select private.store_can('clientes')) then
    raise exception 'customer access denied' using errcode = '42501';
  end if;
  perform private.manage_customer_registration(p_id, p_action);
end; $$;
revoke all on function public.manage_customer_registration(uuid, text) from public, anon;
grant execute on function public.manage_customer_registration(uuid, text) to authenticated;

alter function public.update_customer_reference(uuid, uuid, text, text, text) set schema private;
revoke all on function private.update_customer_reference(uuid, uuid, text, text, text) from public, anon, authenticated, service_role;
create function public.update_customer_reference(p_id uuid, p_customer_id uuid, p_name text, p_phone text, p_relation text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) and not (select private.store_can('clientes')) then
    raise exception 'customer access denied' using errcode = '42501';
  end if;
  perform private.update_customer_reference(p_id, p_customer_id, p_name, p_phone, p_relation);
end; $$;
revoke all on function public.update_customer_reference(uuid, uuid, text, text, text) from public, anon;
grant execute on function public.update_customer_reference(uuid, uuid, text, text, text) to authenticated;
-- Customer import and new references use the customers / customer_references insert policies, which the
-- new-sale flow also needs; the server actions check "clientes" for those screens.

-- produtos ------------------------------------------------------------------------------------
alter function public.adjust_stock(uuid, uuid, integer, text, text) set schema private;
revoke all on function private.adjust_stock(uuid, uuid, integer, text, text) from public, anon, authenticated, service_role;
create function public.adjust_stock(p_product_id uuid, p_variant_id uuid, p_delta integer, p_reason text, p_note text)
returns integer language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.store_can('produtos')) then raise exception 'store access required' using errcode = '42501'; end if;
  return private.adjust_stock(p_product_id, p_variant_id, p_delta, p_reason, p_note);
end; $$;
revoke all on function public.adjust_stock(uuid, uuid, integer, text, text) from public, anon;
grant execute on function public.adjust_stock(uuid, uuid, integer, text, text) to authenticated;

alter function public.reverse_stock_movement(uuid, text) set schema private;
revoke all on function private.reverse_stock_movement(uuid, text) from public, anon, authenticated, service_role;
create function public.reverse_stock_movement(p_id uuid, p_reason text)
returns integer language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.store_can('produtos')) then raise exception 'store selling access required' using errcode = '42501'; end if;
  return private.reverse_stock_movement(p_id, p_reason);
end; $$;
revoke all on function public.reverse_stock_movement(uuid, text) from public, anon;
grant execute on function public.reverse_stock_movement(uuid, text) to authenticated;

notify pgrst, 'reload schema';
