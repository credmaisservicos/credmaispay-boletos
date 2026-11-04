-- Installment limit by store segment (owner decision): ótica up to 6, every other segment up to 12.
-- Enforced in the database on proposals, approvals, sales and saved products, so no screen can go above it.
-- Renegotiation agreements keep their own limit.
alter table public.platform_settings
  add column max_installments integer not null default 12 check (max_installments between 1 and 48),
  add column max_installments_by_segment jsonb not null default '{"otica": 6}'::jsonb check (jsonb_typeof(max_installments_by_segment) = 'object');
grant select (max_installments, max_installments_by_segment) on public.platform_settings to authenticated;

create or replace function private.store_max_installments(p_store_id uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select (s.max_installments_by_segment ->> st.segment)::integer from public.stores st where st.id = p_store_id and st.segment is not null),
    s.max_installments)
  from public.platform_settings s where s.singleton
$$;
revoke all on function private.store_max_installments(uuid) from public;
grant execute on function private.store_max_installments(uuid) to authenticated;

-- What the store screens use to limit the options (own store only).
create or replace function public.my_max_installments()
returns integer language sql stable security definer set search_path = '' as $$
  select private.store_max_installments((select private.current_store_id()))
$$;
revoke all on function public.my_max_installments() from public, anon;
grant execute on function public.my_max_installments() to authenticated;

create or replace function private.enforce_installment_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_store uuid; v_count integer; v_max integer;
begin
  if tg_table_name = 'application_decisions' then
    if new.action <> 'approved' or new.approved_installment_count is null then return new; end if;
    select store_id into v_store from public.applications where id = new.application_id;
    v_count := new.approved_installment_count;
  elsif tg_table_name = 'applications' then
    v_store := new.store_id; v_count := new.proposed_installment_count;
  else
    v_store := new.store_id; v_count := new.installment_count;
  end if;
  v_max := private.store_max_installments(v_store);
  if v_max is not null and v_count > v_max then
    raise exception 'parcelas_acima_do_limite: no máximo % parcelas para esta loja', v_max using errcode = '22023';
  end if;
  return new;
end; $$;

create trigger applications_installment_limit before insert or update of proposed_installment_count on public.applications
  for each row execute function private.enforce_installment_limit();
create trigger application_decisions_installment_limit before insert on public.application_decisions
  for each row execute function private.enforce_installment_limit();
create trigger sales_installment_limit before insert on public.sales
  for each row execute function private.enforce_installment_limit();
create trigger store_products_installment_limit before insert or update of installment_count on public.store_products
  for each row execute function private.enforce_installment_limit();

-- Admin changes the limits (default and per segment).
create or replace function public.set_installment_limits(p_default integer, p_by_segment jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('settings')) then raise exception 'admin required' using errcode = '42501'; end if;
  if p_default is null or p_default not between 1 and 48 or p_by_segment is null or jsonb_typeof(p_by_segment) <> 'object'
    or exists (select 1 from jsonb_each(p_by_segment) e where jsonb_typeof(e.value) <> 'number' or (e.value)::integer not between 1 and 48) then
    raise exception 'invalid limits' using errcode = '22023';
  end if;
  update public.platform_settings set max_installments = p_default, max_installments_by_segment = p_by_segment where singleton;
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'settings.changed', jsonb_build_object('area', 'installment_limits', 'default', p_default, 'by_segment', p_by_segment));
end; $$;
revoke all on function public.set_installment_limits(integer, jsonb) from public, anon;
grant execute on function public.set_installment_limits(integer, jsonb) to authenticated;
