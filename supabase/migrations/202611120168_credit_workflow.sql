-- Credit analysis module: manual priority, who is viewing a request, automatic distribution,
-- internal notes on requests, restriction categories with temporary expiry, linked CPFs and
-- preapproval edits. The credit decision stays human; nothing here approves or refuses.

-- Manual priority set by an operator (in addition to "customer waiting in the store").
alter table public.applications add column operator_priority boolean not null default false;
create function public.set_application_priority(p_id uuid, p_priority boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  update public.applications set operator_priority = coalesce(p_priority, false) where id = p_id;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
end$$;

-- Who has a request open right now (heartbeat every minute; older than 3 minutes counts as gone).
create table public.application_viewers (
  application_id uuid not null references public.applications(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  seen_at timestamptz not null default now(),
  primary key (application_id, user_id)
);
alter table public.application_viewers enable row level security;
revoke all on public.application_viewers from anon, authenticated;
grant select on public.application_viewers to authenticated;
create policy application_viewers_read on public.application_viewers for select to authenticated using ((select private.is_operator()));
create function public.touch_application_view(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  insert into public.application_viewers (application_id, user_id, seen_at) values (p_id, (select auth.uid()), now())
  on conflict (application_id, user_id) do update set seen_at = now();
  delete from public.application_viewers where seen_at < now() - interval '1 hour';
end$$;

-- Automatic distribution: a new submitted request goes to the active credit analyst with the fewest open requests.
alter table public.platform_settings add column auto_assign_enabled boolean not null default false;
grant select (auto_assign_enabled) on public.platform_settings to authenticated;
create function public.set_auto_assign(p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  update public.platform_settings set auto_assign_enabled = coalesce(p_enabled, false), updated_by = (select auth.uid()), updated_at = now() where singleton;
end$$;
create function private.auto_assign_application()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  if new.status <> 'submitted' or (tg_op = 'UPDATE' and old.status = 'submitted') then return new; end if;
  if not coalesce((select auto_assign_enabled from public.platform_settings where singleton), false) then return new; end if;
  if exists (select 1 from public.application_assignments where application_id = new.id) then return new; end if;
  select m.user_id into v_user
  from public.user_memberships m
  where m.role = 'operator' and m.active and coalesce(m.operator_role, 'admin') in ('admin', 'analyst')
  order by (select count(*) from public.application_assignments aa join public.applications a on a.id = aa.application_id
            where aa.user_id = m.user_id and a.status in ('submitted', 'in_review')), m.user_id
  limit 1;
  if v_user is not null then
    insert into public.application_assignments (application_id, store_id, user_id, assigned_by) values (new.id, new.store_id, v_user, null)
    on conflict (application_id) do nothing;
  end if;
  return new;
end$$;
revoke all on function private.auto_assign_application() from public, anon, authenticated;
create trigger applications_auto_assign after insert or update of status on public.applications
  for each row execute function private.auto_assign_application();

-- Internal notes also on requests.
alter table public.operator_internal_notes drop constraint operator_internal_notes_entity_check;
alter table public.operator_internal_notes add constraint operator_internal_notes_entity_check check (entity in ('customer_request', 'support_ticket', 'application'));

-- Restrictions: category and optional end date. Expired ones are closed by the daily job, so every
-- existing "removed_at is null" check keeps working.
alter table public.cpf_restrictions
  add column category text not null default 'outro' check (category in ('golpe', 'fraude', 'inadimplencia', 'outro')),
  add column expires_on date;
create function public.update_cpf_restriction(p_id uuid, p_category text, p_reason text, p_expires_on date)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if coalesce(p_category, '') not in ('golpe', 'fraude', 'inadimplencia', 'outro') or length(trim(coalesce(p_reason, ''))) not between 5 and 500
     or (p_expires_on is not null and p_expires_on <= (now() at time zone 'America/Sao_Paulo')::date) then
    raise exception 'invalid restriction' using errcode = '22023';
  end if;
  update public.cpf_restrictions set category = p_category, reason = trim(p_reason), expires_on = p_expires_on where id = p_id and removed_at is null;
  if not found then raise exception 'restriction not found' using errcode = 'P0002'; end if;
end$$;
create function public.expire_cpf_restrictions()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.cpf_restrictions set removed_at = now(), removed_reason = 'Restrição temporária vencida'
  where removed_at is null and expires_on is not null and expires_on < (now() at time zone 'America/Sao_Paulo')::date;
  get diagnostics v_count = row_count;
  return v_count;
end$$;
revoke all on function public.expire_cpf_restrictions() from public, anon, authenticated;

-- CPFs that share a phone or an address with an active restriction: for the analyst to check, never to block.
create function public.cpf_restriction_links()
returns table (cpf text, linked_to text, via text, last_application_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with restricted as (
    select distinct c.cpf, nullif(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), '') phone,
           nullif(lower(trim(coalesce(c.address_line, '') || ' ' || coalesce(c.postal_code, ''))), '') address
    from public.cpf_restrictions r join public.customers c on c.cpf = r.cpf where r.removed_at is null
  )
  select distinct on (c.cpf) c.cpf, r.cpf,
         case when r.phone is not null and regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') = r.phone then 'telefone' else 'endereço' end,
         (select max(a.created_at) from public.applications a where a.customer_id = c.id)
  from public.customers c join restricted r on c.cpf <> r.cpf and (
    (r.phone is not null and regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') = r.phone)
    or (r.address is not null and lower(trim(coalesce(c.address_line, '') || ' ' || coalesce(c.postal_code, ''))) = r.address))
  where not exists (select 1 from public.cpf_restrictions x where x.cpf = c.cpf and x.removed_at is null)
  order by c.cpf
  limit 50;
end$$;

-- Preapproval: change the amount, installments or validity of an active one.
create function public.update_preapproval(p_id uuid, p_amount_cents bigint, p_max_installments smallint, p_valid_until date)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if coalesce(p_amount_cents, 0) not between 100 and 100000000 or (p_max_installments is not null and p_max_installments not between 1 and 24)
     or p_valid_until is null or p_valid_until < (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'invalid preapproval' using errcode = '22023';
  end if;
  update public.cpf_preapprovals set amount_cents = p_amount_cents, max_installments = p_max_installments, valid_until = p_valid_until
  where id = p_id and revoked_at is null;
  if not found then raise exception 'preapproval not found' using errcode = 'P0002'; end if;
end$$;

revoke all on function public.set_application_priority(uuid, boolean), public.touch_application_view(uuid), public.set_auto_assign(boolean),
  public.update_cpf_restriction(uuid, text, text, date), public.cpf_restriction_links(), public.update_preapproval(uuid, bigint, smallint, date) from public, anon;
grant execute on function public.set_application_priority(uuid, boolean), public.touch_application_view(uuid), public.set_auto_assign(boolean),
  public.update_cpf_restriction(uuid, text, text, date), public.cpf_restriction_links(), public.update_preapproval(uuid, bigint, smallint, date) to authenticated;

notify pgrst, 'reload schema';
