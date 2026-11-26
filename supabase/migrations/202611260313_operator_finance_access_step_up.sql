create or replace function public.assign_operator(p_user_id uuid, p_operator_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_operator_role not in ('admin', 'analyst', 'finance') then raise exception 'invalid role' using errcode = '22023'; end if;
  if exists (select 1 from public.user_memberships where user_id = p_user_id and role <> 'operator') then
    raise exception 'user belongs to a store' using errcode = '23505';
  end if;
  insert into public.user_memberships (user_id, role, operator_role, active)
  values (p_user_id, 'operator', p_operator_role, true)
  on conflict (user_id) do update set operator_role = excluded.operator_role, active = true;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (null, (select auth.uid()), 'operator.assigned', jsonb_build_object('user_id', p_user_id, 'operator_role', p_operator_role));
end;
$$;

create or replace function public.set_operator_access(p_user_id uuid, p_operator_role text, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_operator_role not in ('admin', 'analyst', 'finance') or p_active is null then raise exception 'invalid role' using errcode = '22023'; end if;
  update public.user_memberships set operator_role = p_operator_role, active = p_active
  where user_id = p_user_id and role = 'operator';
  if not found then raise exception 'operator not found' using errcode = 'P0002'; end if;
  -- Never leave the platform without an active admin.
  if not exists (select 1 from public.user_memberships where role = 'operator' and operator_role = 'admin' and active) then
    raise exception 'at least one active admin is required' using errcode = '22023';
  end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (null, (select auth.uid()), 'operator.access_changed', jsonb_build_object('user_id', p_user_id, 'operator_role', p_operator_role, 'active', p_active));
end;
$$;

create or replace function public.approve_store_advance(p_payout_id uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
declare v public.store_payouts; v_sale public.sales;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  select s.* into v_sale from public.store_payouts p join public.sales s on s.id = p.sale_id
  where p.id = p_payout_id and p.source = 'advance' for update of s;
  if not found then raise exception 'advance not awaiting approval' using errcode = '22023'; end if;
  if v_sale.status not in ('active', 'paid') or (coalesce(v_sale.entry_cents, 0) > 0 and v_sale.entry_status is distinct from 'paid') then
    raise exception 'advance not eligible' using errcode = '22023';
  end if;
  update public.store_payouts set status = 'pending', approved_at = now(), approved_by = (select auth.uid())
  where id = p_payout_id and source = 'advance' and status = 'awaiting_approval'
  returning * into v;
  if not found then raise exception 'advance not awaiting approval' using errcode = '22023'; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v.store_id, (select auth.uid()), 'payout.advance_approved', jsonb_build_object('payout_id', v.id, 'sale_id', v.sale_id, 'amount_cents', v.amount_cents));
end $$;

create or replace function public.set_store_payout_destination(
  p_store_id uuid, p_method text, p_destination text, p_pix_key_type text default null
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_method is null or p_method not in ('transfer', 'pix') or nullif(trim(p_destination), '') is null or length(p_destination) > 140
    or (p_method = 'pix' and (p_pix_key_type is null or p_pix_key_type not in ('CPF', 'CNPJ', 'EMAIL', 'PHONE', 'RANDOM'))) then
    raise exception 'invalid payout destination' using errcode = '22023';
  end if;
  if exists (select 1 from public.stores where id = p_store_id and parent_store_id is not null) then
    raise exception 'branch payout is inherited from its parent store' using errcode = '22023';
  end if;
  update public.stores set payout_method = p_method, payout_destination = trim(p_destination),
    payout_pix_key_type = case when p_method = 'pix' then p_pix_key_type else null end where id = p_store_id;
  if not found then raise exception 'store not found' using errcode = 'P0002'; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), 'store.payout_destination_updated', jsonb_build_object('method', p_method));
end; $$;
