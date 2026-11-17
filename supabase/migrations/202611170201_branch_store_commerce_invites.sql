-- Link related stores without sharing customer records or logins. Signup invites pin the store's
-- segment, recipient, parent payout destination, and any store-specific fee exemptions.
alter table public.stores
  add column parent_store_id uuid references public.stores(id),
  add column setup_fee_cents bigint check (setup_fee_cents is null or setup_fee_cents between 0 and 10000000),
  add constraint stores_parent_not_self check (parent_store_id is null or parent_store_id <> id);
create index stores_parent_store_idx on public.stores(parent_store_id) where parent_store_id is not null;

create function private.sync_branch_payout_destination()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_parent public.stores;
begin
  if new.parent_store_id is not null then
    select * into v_parent from public.stores where id = new.parent_store_id;
    if not found or v_parent.payout_method is distinct from 'pix'
      or nullif(trim(v_parent.payout_destination), '') is null or v_parent.payout_pix_key_type is null then
      raise exception 'parent store payout unavailable' using errcode = '22023';
    end if;
    new.payout_method := v_parent.payout_method;
    new.payout_destination := v_parent.payout_destination;
    new.payout_pix_key_type := v_parent.payout_pix_key_type;
  elsif exists (select 1 from public.stores where parent_store_id = new.id)
    and (new.payout_method is distinct from 'pix' or nullif(trim(new.payout_destination), '') is null or new.payout_pix_key_type is null) then
    raise exception 'parent store must retain an active Pix destination while branches are linked' using errcode = '22023';
  end if;
  return new;
end; $$;
create trigger stores_branch_payout_guard
before update of parent_store_id, payout_method, payout_destination, payout_pix_key_type on public.stores
for each row execute function private.sync_branch_payout_destination();

create function private.propagate_parent_payout_destination()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.stores set payout_method = new.payout_method, payout_destination = new.payout_destination,
    payout_pix_key_type = new.payout_pix_key_type
  where parent_store_id = new.id and (payout_method, payout_destination, payout_pix_key_type)
    is distinct from (new.payout_method, new.payout_destination, new.payout_pix_key_type);
  return new;
end; $$;
create trigger stores_sync_branch_payout
after update of payout_method, payout_destination, payout_pix_key_type on public.stores
for each row when (old.payout_method is distinct from new.payout_method
  or old.payout_destination is distinct from new.payout_destination
  or old.payout_pix_key_type is distinct from new.payout_pix_key_type)
execute function private.propagate_parent_payout_destination();

alter table public.store_signup_invites
  add column target_email text check (target_email is null or (length(target_email) <= 254 and target_email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$')),
  add column segment text check (segment is null or segment in ('otica', 'moveis', 'eletro', 'celulares', 'informatica', 'roupas', 'calcados', 'joias', 'materiais_construcao', 'motos_bicicletas', 'auto_pecas', 'saude', 'beleza', 'educacao', 'servicos', 'outro')),
  add column segment_other text check (segment_other is null or length(segment_other) <= 80),
  add column parent_store_id uuid references public.stores(id),
  add column commission_rate_bps integer check (commission_rate_bps is null or commission_rate_bps between 0 and 10000),
  add column monthly_fee_cents bigint check (monthly_fee_cents is null or monthly_fee_cents >= 0),
  add column setup_fee_cents bigint check (setup_fee_cents is null or setup_fee_cents between 0 and 10000000),
  add constraint store_signup_invite_commerce_segment check ((segment = 'outro') = (segment_other is not null));

create function public.create_targeted_store_signup_invite(
  p_token_hash text, p_label text, p_days integer, p_target_email text, p_segment text,
  p_segment_other text, p_parent_store_id uuid, p_commission_rate_bps integer,
  p_monthly_fee_cents bigint, p_setup_fee_cents bigint
)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid; v_email text := lower(trim(coalesce(p_target_email, ''))); v_parent public.stores;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if coalesce(p_token_hash, '') !~ '^[0-9a-f]{64}$' or coalesce(p_days, 0) not between 1 and 30
    or (v_email <> '' and v_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$')
    or p_segment is not null and p_segment not in ('otica', 'moveis', 'eletro', 'celulares', 'informatica', 'roupas', 'calcados', 'joias', 'materiais_construcao', 'motos_bicicletas', 'auto_pecas', 'saude', 'beleza', 'educacao', 'servicos', 'outro')
    or (p_segment = 'outro' and nullif(trim(coalesce(p_segment_other, '')), '') is null)
    or (p_segment is distinct from 'outro' and nullif(trim(coalesce(p_segment_other, '')), '') is not null)
    or (p_commission_rate_bps is not null and p_commission_rate_bps not between 0 and 10000)
    or (p_monthly_fee_cents is not null and p_monthly_fee_cents < 0)
    or (p_setup_fee_cents is not null and p_setup_fee_cents not between 0 and 10000000) then
    raise exception 'invalid invite' using errcode = '22023';
  end if;
  if p_parent_store_id is not null then
    if v_email = '' or p_segment is distinct from 'otica'
      or p_commission_rate_bps is not null or p_monthly_fee_cents is not null or p_setup_fee_cents is not null then
      raise exception 'invalid branch invite' using errcode = '22023';
    end if;
    select * into v_parent from public.stores where id = p_parent_store_id for share;
    if not found or not v_parent.active or v_parent.parent_store_id is not null or v_parent.segment is distinct from 'otica'
      or v_parent.payout_method is distinct from 'pix' or nullif(trim(v_parent.payout_destination), '') is null
      or v_parent.payout_pix_key_type is null then
      raise exception 'parent store payout unavailable' using errcode = '22023';
    end if;
  end if;
  insert into public.store_signup_invites (token_hash, label, created_by, expires_at, target_email, segment, segment_other,
    parent_store_id, commission_rate_bps, monthly_fee_cents, setup_fee_cents)
  values (p_token_hash, nullif(left(trim(coalesce(p_label, '')), 120), ''), (select auth.uid()), now() + make_interval(days => p_days),
    nullif(v_email, ''), p_segment, case when p_segment = 'outro' then left(trim(p_segment_other), 80) end,
    p_parent_store_id, p_commission_rate_bps, p_monthly_fee_cents, p_setup_fee_cents)
  returning id into v_id;
  insert into public.audit_events (actor_id, event_type, details)
  values ((select auth.uid()), 'store.signup_invited', jsonb_build_object('invite_id', v_id, 'label', p_label, 'days', p_days,
    'targeted', v_email <> '', 'parent_store_id', p_parent_store_id, 'segment', p_segment,
    'fee_exemption', p_commission_rate_bps = 0 and p_monthly_fee_cents = 0 and p_setup_fee_cents = 0));
  return v_id;
end; $$;
revoke all on function public.create_targeted_store_signup_invite(text, text, integer, text, text, text, uuid, integer, bigint, bigint) from public, anon;
grant execute on function public.create_targeted_store_signup_invite(text, text, integer, text, text, text, uuid, integer, bigint, bigint) to authenticated;

create or replace function public.store_signup_invite_status(p_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_build_object('valid', i.used_at is null and i.revoked_at is null and i.expires_at > now(),
      'used', i.used_at is not null, 'label', i.label, 'segment', coalesce(i.segment, 'otica'),
      'segmentOther', i.segment_other, 'sharedPayout', i.parent_store_id is not null)
      || case when i.parent_request_id is not null and i.used_at is null and i.revoked_at is null and i.expires_at > now() then coalesce((
        select jsonb_build_object('correction', true, 'reason', r.reason, 'prefill', r.data - 'cnpj_card_object_path' - 'slug' - 'owner_cpf' - 'responsible_cpf'
          - 'responsible_email' - 'email' - 'payout_pix_key' - 'payout_pix_key_type')
        from public.store_signup_requests r where r.id = i.parent_request_id and r.status = 'needs_correction'), '{}'::jsonb)
      else '{}'::jsonb end
    from public.store_signup_invites i where i.token_hash = private.signup_token_hash(p_token)
  ), jsonb_build_object('valid', false, 'used', false));
$$;
revoke all on function public.store_signup_invite_status(text) from public;
grant execute on function public.store_signup_invite_status(text) to anon, authenticated;

-- Corrections retain invite restrictions, including the branch parent and fixed commercial terms.
create or replace function public.return_store_signup_for_correction(p_id uuid, p_reason text, p_token_hash text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.store_signup_requests; v_invite public.store_signup_invites; v_has_invite boolean;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 500 or coalesce(p_token_hash, '') !~ '^[0-9a-f]{64}$' then raise exception 'invalid correction' using errcode = '22023'; end if;
  select * into v_row from public.store_signup_requests where id = p_id for update;
  if not found or v_row.status not in ('pending', 'rejected', 'needs_correction') then raise exception 'invalid request state' using errcode = '22023'; end if;
  if exists(select 1 from public.store_signup_requests where parent_request_id = p_id and status in ('pending', 'needs_correction')) then raise exception 'revision already pending' using errcode = '22023'; end if;
  select * into v_invite from public.store_signup_invites where id = v_row.invite_id for share;
  v_has_invite := found;
  update public.store_signup_invites set revoked_at = now() where parent_request_id = p_id and used_at is null and revoked_at is null;
  update public.store_signup_requests set status = 'needs_correction', reason = trim(p_reason), reviewed_at = now(), reviewed_by = (select auth.uid()) where id = p_id;
  insert into public.store_signup_invites(token_hash, label, created_by, expires_at, parent_request_id,
    target_email, segment, segment_other, parent_store_id, commission_rate_bps, monthly_fee_cents, setup_fee_cents)
  values(p_token_hash, 'Correção de cadastro', (select auth.uid()), now() + interval '7 days', p_id,
    case when v_has_invite then v_invite.target_email end, case when v_has_invite then v_invite.segment end,
    case when v_has_invite then v_invite.segment_other end, case when v_has_invite then v_invite.parent_store_id end,
    case when v_has_invite then v_invite.commission_rate_bps end, case when v_has_invite then v_invite.monthly_fee_cents end,
    case when v_has_invite then v_invite.setup_fee_cents end);
  insert into public.admin_management_history(entity, entity_id, operation, reason, before_data, actor_id)
  values('signup', p_id::text, 'returned', trim(p_reason), to_jsonb(v_row), (select auth.uid()));
  insert into public.audit_events(actor_id, event_type, details) values((select auth.uid()), 'store.signup_returned', jsonb_build_object('request_id', p_id, 'reason', trim(p_reason)));
end; $$;

create or replace function public.submit_store_signup(p_token text, p_data jsonb)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  v_invite public.store_signup_invites;
  v_id uuid;
  v_upload_id uuid;
  v_document_path text := coalesce(p_data ->> 'cnpj_card_object_path', '');
  v_data jsonb;
begin
  select * into v_invite from public.store_signup_invites
  where token_hash = private.signup_token_hash(p_token) for update;
  if not found or v_invite.used_at is not null or v_invite.revoked_at is not null or v_invite.expires_at <= now() then
    raise exception 'invite not available' using errcode = '22023';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text) > 20000
    or length(trim(coalesce(p_data ->> 'name', ''))) not between 2 and 120
    or coalesce(p_data ->> 'responsible_email', '') !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then
    raise exception 'invalid data' using errcode = '22023';
  end if;
  if v_invite.target_email is not null and lower(trim(p_data ->> 'responsible_email')) is distinct from v_invite.target_email then
    raise exception 'invite email mismatch' using errcode = '22023';
  end if;
  v_data := p_data || jsonb_build_object('segment', coalesce(v_invite.segment, 'otica'), 'segment_other', coalesce(v_invite.segment_other, ''));
  if v_invite.parent_store_id is not null then v_data := v_data - 'payout_pix_key' - 'payout_pix_key_type'; end if;
  if not private.valid_store_signup_identity(v_data) then raise exception 'invalid identity' using errcode = '22023'; end if;
  if coalesce(v_data ->> 'person_type', 'pj') = 'pj' then
    if v_document_path !~ '^signup/[0-9a-f-]{36}[.](jpg|png|pdf)$'
      or not exists (select 1 from storage.objects where bucket_id = 'store-registration-documents' and name = v_document_path) then
      raise exception 'cnpj card required' using errcode = '22023';
    end if;
    select id into v_upload_id from public.store_signup_document_uploads
    where object_path = v_document_path and ip_hash is null and cleanup_claimed_at is null
      and created_at > now() - interval '1 hour'
    for update;
    if v_upload_id is null then raise exception 'cnpj card required' using errcode = '22023'; end if;
  end if;
  update public.store_signup_invites set used_at = now() where id = v_invite.id;
  insert into public.store_signup_requests (invite_id, data) values (v_invite.id, v_data) returning id into v_id;
  delete from public.store_signup_document_uploads where id = v_upload_id;
  insert into public.audit_events (event_type, details)
  values ('store.signup_submitted', jsonb_build_object('request_id', v_id, 'name', v_data ->> 'name'));
  perform private.notify_operator_admins(null, null, null, 'store.signup_submitted', '/operador/lojas/cadastros',
    jsonb_build_object('name', v_data ->> 'name'));
  return v_id;
end; $$;
revoke all on function public.submit_store_signup(text, jsonb) from public;
grant execute on function public.submit_store_signup(text, jsonb) to anon, authenticated;

-- Preserve the multi-unit approval behavior while applying branch payout and store fee terms atomically.
create or replace function public.approve_store_signup(p_request_id uuid, p_slug text)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  v_request public.store_signup_requests;
  v_invite public.store_signup_invites;
  v_parent public.stores;
  v_id uuid;
  v_slug text := lower(trim(coalesce(p_slug, '')));
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_request from public.store_signup_requests where id = p_request_id for update;
  if not found or v_request.status <> 'pending' then raise exception 'request not pending' using errcode = '22023'; end if;
  if v_slug !~ '^[a-z0-9-]{2,120}$' then raise exception 'invalid slug' using errcode = '22023'; end if;
  if v_request.owner_user_id is not null and not private.is_unit_owner(v_request.owner_user_id) then
    raise exception 'owner not eligible' using errcode = '22023';
  end if;
  if v_request.invite_id is not null then
    select * into v_invite from public.store_signup_invites where id = v_request.invite_id for share;
    if v_invite.target_email is not null and lower(trim(v_request.data ->> 'responsible_email')) is distinct from v_invite.target_email then
      raise exception 'invite email mismatch' using errcode = '22023';
    end if;
    v_request.data := v_request.data || jsonb_build_object('segment', coalesce(v_invite.segment, 'otica'), 'segment_other', coalesce(v_invite.segment_other, ''));
    if v_invite.parent_store_id is not null then
      v_request.data := v_request.data - 'payout_pix_key' - 'payout_pix_key_type';
      select * into v_parent from public.stores where id = v_invite.parent_store_id for share;
      if not found or not v_parent.active or v_parent.parent_store_id is not null or v_parent.segment is distinct from 'otica'
        or v_parent.payout_method is distinct from 'pix' or nullif(trim(v_parent.payout_destination), '') is null
        or v_parent.payout_pix_key_type is null then
        raise exception 'parent store payout unavailable' using errcode = '22023';
      end if;
    end if;
  end if;
  insert into public.stores (name, slug) values (trim(v_request.data ->> 'name'), v_slug) returning id into v_id;
  perform private.apply_store_registration(v_id, v_request.data, v_request.owner_user_id);
  if v_invite.parent_store_id is not null or v_invite.commission_rate_bps is not null
    or v_invite.monthly_fee_cents is not null or v_invite.setup_fee_cents is not null then
    update public.stores set
      parent_store_id = v_invite.parent_store_id,
      payout_method = case when v_invite.parent_store_id is not null then v_parent.payout_method else payout_method end,
      payout_destination = case when v_invite.parent_store_id is not null then v_parent.payout_destination else payout_destination end,
      payout_pix_key_type = case when v_invite.parent_store_id is not null then v_parent.payout_pix_key_type else payout_pix_key_type end,
      commission_rate_bps = coalesce(v_invite.commission_rate_bps, commission_rate_bps),
      monthly_fee_cents = coalesce(v_invite.monthly_fee_cents, monthly_fee_cents),
      setup_fee_cents = coalesce(v_invite.setup_fee_cents, setup_fee_cents),
      monthly_fee_since = case when v_invite.monthly_fee_cents is not null then (now() at time zone 'America/Sao_Paulo')::date else monthly_fee_since end
    where id = v_id;
  end if;
  update public.store_signup_requests set status = 'approved', reviewed_by = (select auth.uid()), reviewed_at = now(), store_id = v_id
  where id = p_request_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_id, (select auth.uid()), 'store.created', jsonb_build_object('complete', true, 'signup_request_id', p_request_id,
    'unit_of_owner', v_request.owner_user_id, 'parent_store_id', v_invite.parent_store_id,
    'fee_overrides', jsonb_build_object('commission_rate_bps', v_invite.commission_rate_bps,
      'monthly_fee_cents', v_invite.monthly_fee_cents, 'setup_fee_cents', v_invite.setup_fee_cents)));
  if v_request.owner_user_id is not null then
    insert into public.store_branch_access (user_id, store_id, role, created_by)
    values (v_request.owner_user_id, v_id, 'store_admin', (select auth.uid()));
  end if;
  return v_id;
end; $$;

create or replace function public.generate_monthly_fees() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_settings public.platform_settings;
  v_setup integer := 0;
  v_monthly integer := 0;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_settings from public.platform_settings where singleton;
  insert into public.store_fees (store_id, kind, reference_month, amount_cents, due_on)
  select st.id, 'setup', st.billing_start_on, coalesce(st.setup_fee_cents, v_settings.setup_fee_cents), st.billing_start_on
  from public.stores st
  where st.active and st.billing_start_on <= v_today and coalesce(st.setup_fee_cents, v_settings.setup_fee_cents, 0) > 0
  on conflict do nothing;
  get diagnostics v_setup = row_count;

  insert into public.store_fees (store_id, kind, reference_month, amount_cents, due_on)
  select st.id, 'monthly', p.period_start, coalesce(st.monthly_fee_cents, v_settings.monthly_fee_cents), p.period_start
  from public.stores st
  cross join lateral (
    select (st.billing_start_on + make_interval(months => k))::date as period_start from generate_series(0, 600) as k
  ) p
  where st.active and st.billing_start_on <= v_today and p.period_start <= v_today
    and coalesce(st.monthly_fee_cents, v_settings.monthly_fee_cents, 0) > 0
    and (st.monthly_fee_since is null or p.period_start >= st.monthly_fee_since)
  on conflict do nothing;
  get diagnostics v_monthly = row_count;
  return v_setup + v_monthly;
end $$;

create function public.set_store_fees_with_setup(
  p_store_id uuid, p_commission_rate_bps integer, p_monthly_fee_cents bigint, p_setup_fee_cents bigint
) returns void language plpgsql security definer set search_path = '' as $$
declare v_store public.stores;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if (p_commission_rate_bps is not null and p_commission_rate_bps not between 0 and 10000)
    or (p_monthly_fee_cents is not null and p_monthly_fee_cents < 0)
    or (p_setup_fee_cents is not null and p_setup_fee_cents not between 0 and 10000000) then
    raise exception 'invalid value' using errcode = '22023';
  end if;
  select * into v_store from public.stores where id = p_store_id for update;
  if not found then raise exception 'store not found' using errcode = 'P0002'; end if;
  if v_store.commission_rate_bps is not distinct from p_commission_rate_bps
    and v_store.monthly_fee_cents is not distinct from p_monthly_fee_cents
    and v_store.setup_fee_cents is not distinct from p_setup_fee_cents then return; end if;
  update public.stores set commission_rate_bps = p_commission_rate_bps, monthly_fee_cents = p_monthly_fee_cents,
    setup_fee_cents = p_setup_fee_cents,
    monthly_fee_since = case when v_store.monthly_fee_cents is distinct from p_monthly_fee_cents
      then (now() at time zone 'America/Sao_Paulo')::date else monthly_fee_since end
  where id = p_store_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), 'store.fees_changed', jsonb_build_object(
    'commission_from', v_store.commission_rate_bps, 'commission_to', p_commission_rate_bps,
    'monthly_fee_from', v_store.monthly_fee_cents, 'monthly_fee_to', p_monthly_fee_cents,
    'setup_fee_from', v_store.setup_fee_cents, 'setup_fee_to', p_setup_fee_cents));
end; $$;
revoke all on function public.set_store_fees_with_setup(uuid, integer, bigint, bigint) from public, anon;
grant execute on function public.set_store_fees_with_setup(uuid, integer, bigint, bigint) to authenticated;

create or replace function public.set_store_payout_destination(
  p_store_id uuid, p_method text, p_destination text, p_pix_key_type text default null
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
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

grant select (parent_store_id, setup_fee_cents) on public.stores to authenticated;
