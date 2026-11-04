-- Store self-registration by invite link: an operator admin sends a single-use link, the store fills the full
-- registration form, and an admin approves (the store is created) or rejects it. Only token hashes are stored.

create table public.store_signup_invites (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  label text check (label is null or length(label) <= 120),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz
);
alter table public.store_signup_invites enable row level security;
create policy store_signup_invites_operator_read on public.store_signup_invites for select to authenticated
  using ((select private.is_operator()));

create table public.store_signup_requests (
  id uuid primary key default gen_random_uuid(),
  invite_id uuid not null unique references public.store_signup_invites(id),
  data jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  reason text check (reason is null or length(reason) <= 500),
  store_id uuid references public.stores(id)
);
create index store_signup_requests_status_idx on public.store_signup_requests (status, submitted_at desc);
alter table public.store_signup_requests enable row level security;
create policy store_signup_requests_operator_read on public.store_signup_requests for select to authenticated
  using ((select private.is_operator()));

-- Same list as production after 202611040094, plus the new signup notice.
alter table public.user_notifications drop constraint user_notifications_event_type_check;
alter table public.user_notifications add constraint user_notifications_event_type_check check (event_type = any (array[
  'application.submitted', 'application.approved', 'application.rejected', 'application.needs_information', 'payout.created',
  'payout.failed', 'payment.review', 'agreement.created', 'fee.created', 'sale.cancelled', 'support.message', 'store.payout_changed',
  'document.flagged', 'collection.promise_broken', 'upload.received', 'sale.completed', 'contract.accepted', 'customer.request',
  'pre_application.received', 'application.message', 'sale.cancellation_requested', 'sale.cancellation_decided', 'announcement.new',
  'task.due', 'material.new', 'approval.expiring', 'agreement.proposal_accepted', 'application.transferred', 'board.post',
  'customer.rating', 'lgpd.request', 'lgpd.due', 'sensitive.action', 'customer.unrecognized', 'payout.completed', 'credit.low_balance',
  'fee.block_warning', 'agreement.offer_requested', 'store.signup_submitted']));

create function private.signup_token_hash(p_token text)
returns text language sql immutable set search_path = '' as $$
  select encode(extensions.digest(convert_to(coalesce(p_token, ''), 'UTF8'), 'sha256'), 'hex');
$$;

-- Admin creates an invite; the server generates the token and sends only its SHA-256 hash.
create function public.create_store_signup_invite(p_token_hash text, p_label text, p_days integer)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if coalesce(p_token_hash, '') !~ '^[0-9a-f]{64}$' or coalesce(p_days, 0) not between 1 and 30 then
    raise exception 'invalid invite' using errcode = '22023';
  end if;
  insert into public.store_signup_invites (token_hash, label, created_by, expires_at)
  values (p_token_hash, nullif(left(trim(coalesce(p_label, '')), 120), ''), (select auth.uid()), now() + make_interval(days => p_days))
  returning id into v_id;
  insert into public.audit_events (actor_id, event_type, details)
  values ((select auth.uid()), 'store.signup_invited', jsonb_build_object('invite_id', v_id, 'label', p_label, 'days', p_days));
  return v_id;
end; $$;

create function public.revoke_store_signup_invite(p_invite_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  update public.store_signup_invites set revoked_at = now() where id = p_invite_id and used_at is null and revoked_at is null;
  insert into public.audit_events (actor_id, event_type, details)
  values ((select auth.uid()), 'store.signup_invite_revoked', jsonb_build_object('invite_id', p_invite_id));
end; $$;

-- Public: is this link still usable? Returns only whether it is valid/used and the optional label.
create function public.store_signup_invite_status(p_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_build_object('valid', i.used_at is null and i.revoked_at is null and i.expires_at > now(),
      'used', i.used_at is not null, 'label', i.label)
    from public.store_signup_invites i where i.token_hash = private.signup_token_hash(p_token)
  ), jsonb_build_object('valid', false, 'used', false));
$$;

-- Public: the store submits its registration once per link. The data is validated again when an admin approves.
create function public.submit_store_signup(p_token text, p_data jsonb)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_invite public.store_signup_invites; v_id uuid;
begin
  select * into v_invite from public.store_signup_invites where token_hash = private.signup_token_hash(p_token) for update;
  if not found or v_invite.used_at is not null or v_invite.revoked_at is not null or v_invite.expires_at <= now() then
    raise exception 'invite not available' using errcode = '22023';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text) > 20000
    or length(trim(coalesce(p_data ->> 'name', ''))) not between 2 and 120
    or coalesce(p_data ->> 'responsible_email', '') !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'invalid data' using errcode = '22023';
  end if;
  update public.store_signup_invites set used_at = now() where id = v_invite.id;
  insert into public.store_signup_requests (invite_id, data) values (v_invite.id, p_data) returning id into v_id;
  insert into public.audit_events (event_type, details)
  values ('store.signup_submitted', jsonb_build_object('request_id', v_id, 'name', p_data ->> 'name'));
  perform private.notify_operator_admins(null, null, null, 'store.signup_submitted', '/operador/lojas/cadastros',
    jsonb_build_object('name', p_data ->> 'name'));
  return v_id;
end; $$;

-- Admin approves: creates the store with the submitted data (validated by apply_store_registration).
create function public.approve_store_signup(p_request_id uuid, p_slug text)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_request public.store_signup_requests; v_id uuid; v_slug text := lower(trim(coalesce(p_slug, '')));
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_request from public.store_signup_requests where id = p_request_id for update;
  if not found or v_request.status <> 'pending' then raise exception 'request not pending' using errcode = '22023'; end if;
  if v_slug !~ '^[a-z0-9-]{2,120}$' then raise exception 'invalid slug' using errcode = '22023'; end if;
  insert into public.stores (name, slug) values (trim(v_request.data ->> 'name'), v_slug) returning id into v_id;
  perform private.apply_store_registration(v_id, v_request.data);
  update public.store_signup_requests set status = 'approved', reviewed_by = (select auth.uid()), reviewed_at = now(), store_id = v_id
  where id = p_request_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_id, (select auth.uid()), 'store.created', jsonb_build_object('complete', true, 'signup_request_id', p_request_id));
  return v_id;
end; $$;

create function public.reject_store_signup(p_request_id uuid, p_reason text)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 500 then raise exception 'invalid reason' using errcode = '22023'; end if;
  update public.store_signup_requests set status = 'rejected', reviewed_by = (select auth.uid()), reviewed_at = now(), reason = trim(p_reason)
  where id = p_request_id and status = 'pending';
  if not found then raise exception 'request not pending' using errcode = '22023'; end if;
  insert into public.audit_events (actor_id, event_type, details)
  values ((select auth.uid()), 'store.signup_rejected', jsonb_build_object('request_id', p_request_id, 'reason', trim(p_reason)));
end; $$;

revoke all on function private.signup_token_hash(text) from public, anon, authenticated;
revoke all on function public.create_store_signup_invite(text, text, integer), public.revoke_store_signup_invite(uuid),
  public.approve_store_signup(uuid, text), public.reject_store_signup(uuid, text) from public, anon;
grant execute on function public.create_store_signup_invite(text, text, integer), public.revoke_store_signup_invite(uuid),
  public.approve_store_signup(uuid, text), public.reject_store_signup(uuid, text) to authenticated;
revoke all on function public.store_signup_invite_status(text), public.submit_store_signup(text, jsonb) from public;
grant execute on function public.store_signup_invite_status(text), public.submit_store_signup(text, jsonb) to anon, authenticated;
