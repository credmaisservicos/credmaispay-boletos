-- Customer app UX:
-- 1. Sign in by a one-time WhatsApp link (only the token hash is stored, 10 minutes, single use, bound to the CPF,
--    sharing the hourly limit of the login code).
-- 2. "Keep me signed in for 30 days" per device: sessions now default to 12 hours; the login routes extend the new
--    session to 30 days only when the customer ticks the box. Sessions list shows it; any session can be revoked.
-- 3/4. Customer notices: a pre-approval granted by an operator and a referral that becomes 'qualificada' or
--    'recompensada' queue a notice for the customer; the cron sends the push (and the pre-approval WhatsApp, only
--    with a valid phone and without an opt-out), and the app lists the notices.

-- 1. WhatsApp sign-in link ------------------------------------------------------------------------------------
create table public.customer_login_links (
  id uuid primary key default gen_random_uuid(),
  cpf text not null check (cpf ~ '^\d{11}$'),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes',
  used_at timestamptz
);
create index customer_login_links_cpf_idx on public.customer_login_links (cpf, created_at desc);
alter table public.customer_login_links enable row level security;
revoke all on public.customer_login_links from anon, authenticated;
-- No policy: read and written only by the service-role functions below.

-- Codes and links share one budget: 5 per CPF per hour.
create or replace function public.start_customer_login(p_cpf text, p_code_hash text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if v_cpf !~ '^\d{11}$' then return 'invalid'; end if;
  if (select count(*) from public.customer_login_codes where cpf = v_cpf and created_at > now() - interval '1 hour')
     + (select count(*) from public.customer_login_links where cpf = v_cpf and created_at > now() - interval '1 hour') >= 5 then return 'too_many'; end if;
  insert into public.customer_login_codes (cpf, code_hash) values (v_cpf, p_code_hash);
  return 'ok';
end; $$;

create function public.start_customer_login_link(p_cpf text, p_token_hash text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if v_cpf !~ '^\d{11}$' or coalesce(p_token_hash, '') !~ '^[0-9a-f]{64}$' then return 'invalid'; end if;
  if (select count(*) from public.customer_login_codes where cpf = v_cpf and created_at > now() - interval '1 hour')
     + (select count(*) from public.customer_login_links where cpf = v_cpf and created_at > now() - interval '1 hour') >= 5 then return 'too_many'; end if;
  insert into public.customer_login_links (cpf, token_hash) values (v_cpf, p_token_hash);
  return 'ok';
end; $$;

-- Consumes the link (once) and opens the session exactly like verify_customer_login.
create function public.verify_customer_login_link(p_link_hash text, p_token_hash text, p_user_agent text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_link public.customer_login_links;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_link from public.customer_login_links where token_hash = coalesce(p_link_hash, '') for update;
  if not found then return 'invalid'; end if;
  if v_link.used_at is not null then return 'used'; end if;
  if v_link.expires_at < now() then return 'expired'; end if;
  update public.customer_login_links set used_at = now() where id = v_link.id;
  insert into public.customer_sessions (cpf, token_hash, user_agent) values (v_link.cpf, p_token_hash, left(coalesce(p_user_agent, ''), 300));
  return 'ok';
end; $$;

revoke all on function public.start_customer_login_link(text, text), public.verify_customer_login_link(text, text, text) from public, anon, authenticated;
grant execute on function public.start_customer_login_link(text, text), public.verify_customer_login_link(text, text, text) to service_role;

-- 2. Remembered devices --------------------------------------------------------------------------------------
alter table public.customer_sessions add column remembered boolean not null default false;
alter table public.customer_sessions alter column expires_at set default now() + interval '12 hours';
-- Sessions opened before this migration already last 30 days: shown as remembered (their expiry is unchanged).
update public.customer_sessions set remembered = true where revoked_at is null and expires_at > now();

-- Called by the login routes right after a session is opened: sets its lifetime (30 days when remembered,
-- 12 hours otherwise). Only a session created in the last 5 minutes can be changed, so an old one is never extended.
create function public.customer_session_lifetime(p_token_hash text, p_remember boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.customer_sessions
  set remembered = coalesce(p_remember, false),
      expires_at = created_at + case when coalesce(p_remember, false) then interval '30 days' else interval '12 hours' end
  where token_hash = coalesce(p_token_hash, '') and revoked_at is null and created_at > now() - interval '5 minutes';
end; $$;
revoke all on function public.customer_session_lifetime(text, boolean) from public, anon, authenticated;
grant execute on function public.customer_session_lifetime(text, boolean) to service_role;

create or replace function public.customer_sessions_list(p_token text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token); v_hash text := encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
begin
  if v_cpf is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'user_agent', left(s.user_agent, 200), 'created_at', s.created_at, 'last_seen_at', s.last_seen_at,
      'expires_at', s.expires_at, 'remembered', s.remembered, 'current', s.token_hash = v_hash) order by s.created_at desc)
    from public.customer_sessions s where s.cpf = v_cpf and s.revoked_at is null and s.expires_at > now()), '[]'::jsonb);
end; $$;

-- Customer revokes one of the own sessions (the current one too: that signs this device out).
create function public.customer_session_revoke(p_token text, p_id uuid)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return 'invalid_session'; end if;
  update public.customer_sessions set revoked_at = now() where id = p_id and cpf = v_cpf and revoked_at is null;
  return case when found then 'ok' else 'not_found' end;
end; $$;
revoke all on function public.customer_session_revoke(text, uuid) from public;
grant execute on function public.customer_session_revoke(text, uuid) to anon, authenticated;

-- 3/4. Customer notices ---------------------------------------------------------------------------------------
create table public.customer_notices (
  id uuid primary key default gen_random_uuid(),
  cpf text not null check (cpf ~ '^\d{11}$'),
  kind text not null check (kind in ('preapproval', 'referral_qualified', 'referral_rewarded')),
  -- Only what the texts need: amount and validity (pre-approval) or the friend's first name (referral).
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);
create index customer_notices_cpf_idx on public.customer_notices (cpf, created_at desc);
create index customer_notices_pending_idx on public.customer_notices (created_at) where delivered_at is null;
alter table public.customer_notices enable row level security;
revoke all on public.customer_notices from anon, authenticated;
-- No policy: customers read through customer_notices_list (token checked); the cron claims through the service role.

create function private.queue_preapproval_notice()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.customer_notices (cpf, kind, details)
  values (new.cpf, 'preapproval', jsonb_build_object('amount_cents', new.amount_cents, 'max_installments', new.max_installments, 'valid_until', new.valid_until));
  return new;
end; $$;
revoke all on function private.queue_preapproval_notice() from public;
create trigger cpf_preapprovals_notice after insert on public.cpf_preapprovals for each row execute function private.queue_preapproval_notice();

create function private.queue_referral_notice()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('qualificada', 'recompensada') and new.status is distinct from old.status then
    insert into public.customer_notices (cpf, kind, details)
    values (new.referrer_cpf, case when new.status = 'qualificada' then 'referral_qualified' else 'referral_rewarded' end,
      jsonb_build_object('first_name', left(coalesce(nullif(split_part(trim((select p.full_name from public.pre_applications p where p.id = new.pre_application_id)), ' ', 1), ''), 'Seu amigo'), 60)));
  end if;
  return new;
end; $$;
revoke all on function private.queue_referral_notice() from public;
create trigger referrals_notice after update of status on public.referrals for each row execute function private.queue_referral_notice();

-- Cron only: claims undelivered notices of the last 2 days (each is returned once). Push respects a full contact
-- pause; the WhatsApp phone is returned only for a pre-approval and without a WhatsApp opt-out.
create function public.claim_customer_notices(p_limit integer default 100)
returns table (id uuid, cpf text, kind text, details jsonb, push boolean, first_name text, whatsapp_phone text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  return query
    with claimed as (
      update public.customer_notices n set delivered_at = now()
      where n.id in (select x.id from public.customer_notices x where x.delivered_at is null and x.created_at > now() - interval '2 days'
        order by x.created_at limit greatest(1, least(coalesce(p_limit, 100), 500)) for update skip locked)
      returning n.id, n.cpf, n.kind, n.details
    )
    select c.id, c.cpf, c.kind, c.details,
      not exists (select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel = 'all'),
      (select split_part(trim(cu.full_name), ' ', 1) from public.customers cu where cu.cpf = c.cpf order by cu.updated_at desc limit 1),
      case when c.kind = 'preapproval' and not exists (select 1 from public.contact_optouts o where o.cpf = c.cpf and o.channel in ('whatsapp', 'all'))
        then (select cu.phone from public.customers cu where cu.cpf = c.cpf order by cu.updated_at desc limit 1) end
    from claimed c;
end; $$;
revoke all on function public.claim_customer_notices(integer) from public, anon, authenticated;
grant execute on function public.claim_customer_notices(integer) to service_role;

-- Customer app: the latest notices of the signed-in customer.
create function public.customer_notices_list(p_token text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'details', n.details, 'created_at', n.created_at) order by n.created_at desc)
    from (select * from public.customer_notices where cpf = v_cpf order by created_at desc limit 30) n), '[]'::jsonb);
end; $$;
revoke all on function public.customer_notices_list(text) from public;
grant execute on function public.customer_notices_list(text) to anon, authenticated;

-- LGPD: anonymize_customer renames the customer to 'Titular anonimizado'; the notices and sign-in links of that
-- CPF go with it (a trigger, so the long anonymize function stays as it is).
create function private.purge_customer_notices()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.customer_notices where cpf = new.cpf;
  delete from public.customer_login_links where cpf = new.cpf;
  return new;
end; $$;
revoke all on function private.purge_customer_notices() from public;
create trigger customers_purge_notices after update of full_name on public.customers for each row
  when (new.full_name = 'Titular anonimizado' and old.full_name is distinct from new.full_name)
  execute function private.purge_customer_notices();
