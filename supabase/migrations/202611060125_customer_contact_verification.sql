-- Contact changes belong to the CPF identity, across stores. Only server-generated codes can prove possession.
create table public.customer_verified_contacts (
  cpf text primary key check (cpf ~ '^[0-9]{11}$'),
  phone text check (phone is null or phone ~ '^[0-9]{10,11}$'),
  email text check (email is null or length(email) between 3 and 254),
  updated_at timestamptz not null default now()
);
create table public.customer_contact_changes (
  id uuid primary key default gen_random_uuid(),
  cpf text not null check (cpf ~ '^[0-9]{11}$'),
  customer_id uuid not null references public.customers(id),
  actor_id uuid references auth.users(id),
  session_hash text check (session_hash is null or session_hash ~ '^[0-9a-f]{64}$'),
  channel text check (channel in ('phone','email')),
  new_value text,
  code_hash text check (code_hash is null or code_hash ~ '^[0-9a-f]{64}$'),
  old_code_hash text check (old_code_hash is null or old_code_hash ~ '^[0-9a-f]{64}$'),
  recovery_token_hash text check (recovery_token_hash is null or recovery_token_hash ~ '^[0-9a-f]{64}$'),
  old_contacts jsonb not null default '[]',
  reason text check (reason is null or length(reason) between 10 and 1000),
  verification_method text check (verification_method in ('documento_presencial','video_documento','atendimento_documentado')),
  evidence_reference text check (evidence_reference is null or length(evidence_reference) between 10 and 500),
  status text not null default 'authorized' check (status in ('authorized','active','cancelled','verified')),
  delivery text not null default 'pending' check (delivery in ('pending','accepted','unknown')),
  attempts smallint not null default 0 check (attempts between 0 and 5),
  created_at timestamptz not null default now(),
  prepared_at timestamptz,
  expires_at timestamptz not null default now() + interval '5 minutes',
  finished_at timestamptz,
  check ((actor_id is not null and session_hash is null and reason is not null and verification_method is not null and evidence_reference is not null)
    or (actor_id is null and session_hash is not null)),
  check (status = 'authorized' or (channel is not null and new_value is not null and code_hash is not null))
);
create index customer_contact_changes_cpf_created_idx on public.customer_contact_changes(cpf, created_at desc);
create index customer_contact_changes_actor_idx on public.customer_contact_changes(actor_id) where actor_id is not null;
create index customer_contact_changes_customer_idx on public.customer_contact_changes(customer_id);
alter table public.customer_verified_contacts enable row level security;
alter table public.customer_contact_changes enable row level security;
-- Default-deny RLS: history, evidence, recipients and hashes are accessible only through the checked RPCs.
revoke all on public.customer_verified_contacts, public.customer_contact_changes from public, anon, authenticated, service_role;
create policy customer_verified_contacts_admin_read on public.customer_verified_contacts for select to authenticated using ((select private.operator_can('admin')));
create policy customer_contact_changes_admin_read on public.customer_contact_changes for select to authenticated using ((select private.operator_can('admin')));
grant select on public.customer_verified_contacts to authenticated;
grant select(id,cpf,customer_id,actor_id,channel,new_value,reason,verification_method,evidence_reference,status,delivery,attempts,created_at,prepared_at,expires_at,finished_at)
  on public.customer_contact_changes to authenticated;

create or replace function private.crm_contact_locked(p_cpf text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.applications a join public.customers c on c.id = a.customer_id where c.cpf = p_cpf and a.submitted_at is not null)
    or exists(select 1 from public.customer_sessions s where s.cpf = p_cpf)
    or exists(select 1 from public.customer_verified_contacts c where c.cpf = p_cpf)
    or exists(select 1 from public.customer_contact_changes c where c.cpf = p_cpf and c.status in ('authorized','active') and c.expires_at > now());
$$;

create function private.contact_change_summary(p_cpf text, p_session_hash text default null, p_actor uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x.item order by x.created_at desc), '[]'::jsonb) from (
    select c.created_at, jsonb_build_object('id',c.id,'channel',c.channel,'target',
      case when c.new_value = '[anonimizado]' then c.new_value when c.channel = 'phone' then '•••• ' || right(c.new_value,4) else left(c.new_value,1) || '•••@' || split_part(c.new_value,'@',2) end,
      'status',c.status,'delivery',c.delivery,'expires_at',c.expires_at,'expired',c.expires_at <= now(),'created_at',c.created_at,'finished_at',c.finished_at,
      'requires_old',c.actor_id is null,'own',coalesce(c.session_hash = p_session_hash or c.actor_id = p_actor,false))
      || case when p_actor is not null then jsonb_build_object('actor_id',c.actor_id,'reason',c.reason,'verification_method',c.verification_method,'evidence_reference',c.evidence_reference) else '{}'::jsonb end as item
    from public.customer_contact_changes c where c.cpf = p_cpf and c.status <> 'authorized' order by c.created_at desc limit 10
  ) x;
$$;
revoke all on function private.contact_change_summary(text,text,uuid) from public, anon, authenticated;

create function public.customer_contact_info(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token); v public.customers;
begin
  if v_cpf is null then return null; end if;
  select * into v from public.customers where cpf = v_cpf order by created_at desc, id limit 1;
  if not found then return null; end if;
  return jsonb_build_object('phone',v.phone,'email',v.email,'history',private.contact_change_summary(v_cpf,encode(extensions.digest(p_token,'sha256'),'hex'),null));
end; $$;
revoke all on function public.customer_contact_info(text) from public;
grant execute on function public.customer_contact_info(text) to anon, authenticated;

create function public.operator_customer_contact_info(p_customer_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.customers;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  select * into v from public.customers where id = p_customer_id and private.crm_can_customer(id);
  if not found then raise exception 'customer access denied' using errcode = '42501'; end if;
  return jsonb_build_object('phone',v.phone,'email',v.email,'history',private.contact_change_summary(v.cpf,null,(select auth.uid())));
end; $$;
revoke all on function public.operator_customer_contact_info(uuid) from public, anon;
grant execute on function public.operator_customer_contact_info(uuid) to authenticated;

-- A session-authorized recovery permit is separate from the service-only code generation.
create function public.authorize_customer_contact_recovery(p_customer_id uuid, p_reason text, p_method text, p_evidence text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v public.customers; v_id uuid;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  select * into v from public.customers where id = p_customer_id and private.crm_can_customer(id);
  if not found then raise exception 'customer access denied' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason,''))) not between 10 and 1000 or length(trim(coalesce(p_evidence,''))) not between 10 and 500
    or coalesce(p_method,'') not in ('documento_presencial','video_documento','atendimento_documentado') then raise exception 'identity verification required' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v.cpf,0));
  if (select count(*) from public.customer_contact_changes where cpf = v.cpf and created_at > now() - interval '1 hour') >= 10 then return null; end if;
  insert into public.customer_contact_changes(cpf,customer_id,actor_id,reason,verification_method,evidence_reference)
    values(v.cpf,v.id,(select auth.uid()),trim(p_reason),p_method,trim(p_evidence)) returning id into v_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v.store_id,(select auth.uid()),'customer.contact_recovery_authorized',jsonb_build_object('change_id',v_id,'customer_id',v.id,'verification_method',p_method));
  return v_id;
end; $$;
revoke all on function public.authorize_customer_contact_recovery(uuid,text,text,text) from public, anon;
grant execute on function public.authorize_customer_contact_recovery(uuid,text,text,text) to authenticated;

create function public.start_customer_contact_change(p_id uuid, p_token text, p_actor uuid, p_channel text, p_value text, p_code_hash text, p_old_code_hash text, p_recovery_token_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cpf text; v public.customers; v_change public.customer_contact_changes; v_old jsonb; v_session text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_channel not in ('phone','email') or p_channel is null or coalesce(p_code_hash,'') !~ '^[0-9a-f]{64}$'
    or (p_channel = 'phone' and coalesce(p_value,'') !~ '^[0-9]{10,11}$')
    or (p_channel = 'email' and (length(coalesce(p_value,'')) not between 3 and 254 or p_value !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')) then return jsonb_build_object('status','invalid'); end if;
  if p_actor is not null then
    if coalesce(p_recovery_token_hash,'') !~ '^[0-9a-f]{64}$' then return jsonb_build_object('status','invalid'); end if;
    select * into v_change from public.customer_contact_changes where id = p_id and actor_id = p_actor and status = 'authorized' and expires_at > now();
    if not found or not exists(select 1 from public.user_memberships where user_id = p_actor and active and role = 'operator' and operator_role = 'admin') then return jsonb_build_object('status','denied'); end if;
    v_cpf := v_change.cpf;
  else
    if coalesce(p_token,'') !~ '^[A-Za-z0-9_-]{43}$' or coalesce(p_old_code_hash,'') !~ '^[0-9a-f]{64}$' then return jsonb_build_object('status','denied'); end if;
    v_session := encode(extensions.digest(p_token,'sha256'),'hex');
    select cpf into v_cpf from public.customer_sessions where token_hash = v_session and revoked_at is null and expires_at > now();
    if v_cpf is null then return jsonb_build_object('status','denied'); end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_cpf,0));
  if p_actor is null and private.customer_session_cpf(p_token) is distinct from v_cpf then return jsonb_build_object('status','denied'); end if;
  if p_actor is not null then
    perform 1 from public.customer_contact_changes where id = p_id and actor_id = p_actor and status = 'authorized' and expires_at > now() for update;
    if not found then return jsonb_build_object('status','denied'); end if;
  end if;
  select * into v from public.customers where cpf = v_cpf order by created_at desc, id limit 1;
  if not found then return jsonb_build_object('status','denied'); end if;
  if exists(select 1 from public.customer_contact_changes where cpf = v_cpf and prepared_at > now() - interval '1 minute') then return jsonb_build_object('status','cooldown'); end if;
  -- A provider timeout may have delivered a code. Cancellation never resets its resend hold.
  if exists(select 1 from public.customer_contact_changes where cpf = v_cpf and prepared_at is not null and delivery <> 'accepted' and expires_at > now()) then return jsonb_build_object('status','unresolved'); end if;
  if (select count(*) from public.customer_contact_changes where cpf = v_cpf and prepared_at > now() - interval '1 hour') >= 3 then return jsonb_build_object('status','too_many'); end if;
  select coalesce(jsonb_agg(x.item), '[]'::jsonb) into v_old from (
    select distinct jsonb_build_object('phone',regexp_replace(c.phone,'\D','','g'),'email',lower(trim(c.email))) item from public.customers c where c.cpf = v_cpf
  ) x;
  if not exists(select 1 from public.customers c where c.cpf = v_cpf and case when p_channel = 'phone' then regexp_replace(c.phone,'\D','','g') else lower(trim(c.email)) end is distinct from p_value) then return jsonb_build_object('status','unchanged'); end if;
  if p_actor is null and not exists(select 1 from public.customers c where c.cpf = v_cpf and
    case when p_channel = 'phone' then regexp_replace(c.phone,'\D','','g') ~ '^[0-9]{10,11}$' else c.email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' end) then return jsonb_build_object('status','recovery_required'); end if;
  update public.customer_contact_changes set status = 'cancelled', finished_at = now() where cpf = v_cpf and status = 'active';
  if p_actor is null then
    insert into public.customer_contact_changes(id,cpf,customer_id,session_hash,channel,new_value,code_hash,old_code_hash,old_contacts,status,prepared_at,expires_at)
      values(p_id,v_cpf,v.id,v_session,p_channel,p_value,p_code_hash,p_old_code_hash,v_old,'active',now(),now() + interval '10 minutes');
  else
    update public.customer_contact_changes set channel = p_channel,new_value = p_value,code_hash = p_code_hash,recovery_token_hash = p_recovery_token_hash,old_contacts = v_old,status = 'active',prepared_at = now(),expires_at = now() + interval '10 minutes'
      where id = p_id and actor_id = p_actor and status = 'authorized' and expires_at > now();
    if not found then return jsonb_build_object('status','denied'); end if;
  end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v.store_id,p_actor,'customer.contact_change_started',jsonb_build_object('change_id',p_id,'customer_id',v.id,'channel',p_channel,'session_id',
      (select id from public.customer_sessions where token_hash = v_session)));
  return jsonb_build_object('status','ok','id',p_id,'channel',p_channel,'new_value',p_value,'old_contacts',v_old,'expires_at',now() + interval '10 minutes','requires_old',p_actor is null);
end; $$;

create function public.mark_customer_contact_delivery(p_id uuid, p_accepted boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.customer_contact_changes set delivery = case when p_accepted is true then 'accepted' else 'unknown' end where id = p_id and status = 'active' and delivery = 'pending';
end; $$;

create function public.customer_contact_recovery_info(p_id uuid, p_recovery_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.customer_contact_changes;
begin
  if coalesce(p_recovery_token,'') !~ '^[A-Za-z0-9_-]{43}$' then return null; end if;
  select * into v from public.customer_contact_changes where id = p_id and recovery_token_hash = encode(extensions.digest(p_recovery_token,'sha256'),'hex')
    and actor_id is not null and status = 'active' and expires_at > now();
  if not found or not exists(select 1 from public.user_memberships where user_id = v.actor_id and active and role = 'operator' and operator_role = 'admin') then return null; end if;
  return jsonb_build_object('channel',v.channel,'expires_at',v.expires_at);
end; $$;
revoke all on function public.customer_contact_recovery_info(uuid,text) from public;
grant execute on function public.customer_contact_recovery_info(uuid,text) to anon,authenticated;

create function public.finish_customer_contact_change(p_id uuid, p_token text, p_actor uuid, p_code_hash text, p_old_code_hash text, p_cancel boolean default false, p_recovery_token text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v public.customer_contact_changes; v_cpf text; v_store uuid; v_hash text; v_portal_count integer := 0; v_payment_count integer := 0;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select cpf into v_cpf from public.customer_contact_changes where id = p_id;
  if v_cpf is null then return 'denied'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_cpf,0));
  select * into v from public.customer_contact_changes where id = p_id for update;
  if p_cancel and p_actor is null and private.customer_session_cpf(p_token) = v.cpf then
    -- A currently signed-in holder of this CPF may veto an unsolicited recovery or another device's request.
    v_hash := encode(extensions.digest(p_token,'sha256'),'hex');
  elsif p_cancel and p_actor is not null and exists(select 1 from public.user_memberships where user_id = p_actor and active and role = 'operator' and operator_role = 'admin') then
    null;
  elsif v.actor_id is not null then
    if not exists(select 1 from public.user_memberships where user_id = v.actor_id and active and role = 'operator' and operator_role = 'admin') then return 'denied'; end if;
    if p_cancel then
      if p_actor is distinct from v.actor_id and (coalesce(p_recovery_token,'') !~ '^[A-Za-z0-9_-]{43}$' or v.recovery_token_hash is distinct from encode(extensions.digest(p_recovery_token,'sha256'),'hex')) then return 'denied'; end if;
    elsif p_actor is not null or coalesce(p_recovery_token,'') !~ '^[A-Za-z0-9_-]{43}$' or v.recovery_token_hash is distinct from encode(extensions.digest(p_recovery_token,'sha256'),'hex') then return 'denied'; end if;
  else
    if p_actor is not null or private.customer_session_cpf(p_token) is distinct from v.cpf then return 'denied'; end if;
    v_hash := encode(extensions.digest(p_token,'sha256'),'hex');
    if v_hash is distinct from v.session_hash then return 'denied'; end if;
  end if;
  if v.status <> 'active' then return 'closed'; end if;
  if p_cancel then
    update public.customer_contact_changes set status = 'cancelled',finished_at = now() where id = p_id;
    insert into public.audit_events(store_id,actor_id,event_type,details) select store_id,p_actor,'customer.contact_change_cancelled',
      jsonb_build_object('change_id',p_id,'session_id',(select id from public.customer_sessions where token_hash = v_hash),
        'cancelled_by',case when p_actor is not null then 'administrator' when v_hash is not null then 'customer_session' else 'recovery_link_holder' end) from public.customers where id = v.customer_id;
    return 'cancelled';
  end if;
  if v.expires_at <= now() then return 'expired'; end if;
  if v.attempts >= 5 then return 'locked'; end if;
  if v.code_hash is distinct from p_code_hash or (v.actor_id is null and v.old_code_hash is distinct from p_old_code_hash) then
    update public.customer_contact_changes set attempts = attempts + 1 where id = p_id;
    return case when v.attempts >= 4 then 'locked' else 'wrong_code' end;
  end if;
  -- Login issuers use the same advisory lock. Locks on OTP/passkey rows serialize in-flight verifications.
  perform pg_advisory_xact_lock(hashtext('customer_login:' || v.cpf));
  update public.customer_login_codes set used_at = coalesce(used_at,now()) where cpf = v.cpf;
  update public.customer_login_links set used_at = coalesce(used_at,now()) where cpf = v.cpf;
  update public.customer_sessions set revoked_at = now() where cpf = v.cpf and revoked_at is null and (v.actor_id is not null or token_hash <> v.session_hash);
  if v.actor_id is not null then
    delete from public.customer_passkeys where cpf = v.cpf;
    update public.customer_portal_links l set revoked_at = now() from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
      where l.sale_id = s.id and c.cpf = v.cpf and l.revoked_at is null;
    get diagnostics v_portal_count = row_count;
    update public.payment_links l set expires_at = least(l.expires_at,now()) from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
      where l.sale_id = s.id and c.cpf = v.cpf and l.expires_at > now();
    get diagnostics v_payment_count = row_count;
  end if;
  delete from public.webauthn_challenges where cpf = v.cpf;
  update public.customer_contact_changes set status = 'verified',finished_at = now() where id = p_id;
  insert into public.customer_verified_contacts(cpf,phone,email,updated_at) values(v.cpf,case when v.channel = 'phone' then v.new_value end,case when v.channel = 'email' then v.new_value end,clock_timestamp())
    on conflict(cpf) do update set phone = case when v.channel = 'phone' then excluded.phone else customer_verified_contacts.phone end,
      email = case when v.channel = 'email' then excluded.email else customer_verified_contacts.email end,updated_at = clock_timestamp();
  update public.customers set phone = case when v.channel = 'phone' then v.new_value else phone end,
    email = case when v.channel = 'email' then v.new_value else email end,updated_at = now() where cpf = v.cpf;
  for v_store in select distinct store_id from public.customers where cpf = v.cpf loop
    insert into public.audit_events(store_id,actor_id,event_type,details) values(v_store,v.actor_id,'customer.contact_verified',
      jsonb_build_object('change_id',v.id,'channel',v.channel,'recovery',v.actor_id is not null,'source_customer_id',v.customer_id,
        'confirmed_by',case when v.actor_id is not null then 'new_contact_holder' else 'customer_session_and_both_contacts' end,'authorized_by',v.actor_id,
        'session_id',(select id from public.customer_sessions where token_hash = v.session_hash),'other_sessions_revoked',true,'passkeys_removed',v.actor_id is not null,
        'portal_links_revoked',v_portal_count,'payment_links_expired',v_payment_count));
  end loop;
  return 'ok';
end; $$;

revoke all on function public.start_customer_contact_change(uuid,text,uuid,text,text,text,text,text), public.mark_customer_contact_delivery(uuid,boolean),
  public.finish_customer_contact_change(uuid,text,uuid,text,text,boolean,text) from public,anon,authenticated;
grant execute on function public.start_customer_contact_change(uuid,text,uuid,text,text,text,text,text), public.mark_customer_contact_delivery(uuid,boolean),
  public.finish_customer_contact_change(uuid,text,uuid,text,text,boolean,text) to service_role;

-- Cover direct proposal writes too: a new store registration cannot add another OTP destination.
create function private.guard_customer_identity_contacts()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v public.customer_verified_contacts;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.cpf,0));
  if tg_op = 'UPDATE' then
    if new.cpf is distinct from old.cpf then raise exception 'CPF is immutable' using errcode = '22023'; end if;
    if regexp_replace(new.phone,'\D','','g') is not distinct from regexp_replace(old.phone,'\D','','g') and lower(trim(new.email)) is not distinct from lower(trim(old.email)) then return new; end if;
    -- The existing LGPD anonymizer is admin-only. Empty destinations cannot become an OTP bypass.
    if ((select private.operator_can('admin')) or (select auth.role()) = 'service_role') and new.full_name = 'Titular anonimizado' and new.phone = '' and new.email = '' then return new; end if;
    if not private.crm_contact_locked(new.cpf) then return new; end if;
    select * into v from public.customer_verified_contacts where cpf = new.cpf;
    if (regexp_replace(new.phone,'\D','','g') is distinct from regexp_replace(old.phone,'\D','','g') and (v.phone is null or regexp_replace(new.phone,'\D','','g') is distinct from v.phone))
      or (lower(trim(new.email)) is distinct from lower(trim(old.email)) and (v.email is null or lower(trim(new.email)) is distinct from v.email)) then
      raise exception 'verified contact required' using errcode = '55001';
    end if;
  elsif private.crm_contact_locked(new.cpf) and not exists(select 1 from public.customers c where c.cpf = new.cpf
    and regexp_replace(c.phone,'\D','','g') = regexp_replace(new.phone,'\D','','g') and lower(trim(c.email)) = lower(trim(new.email))) then
    raise exception 'verified contact required' using errcode = '55001';
  end if;
  return new;
end; $$;
revoke all on function private.guard_customer_identity_contacts() from public,anon,authenticated;
create trigger customers_verified_contact_guard before insert or update of cpf,phone,email on public.customers for each row execute function private.guard_customer_identity_contacts();

-- An in-flight OTP or passkey must not create a surviving session while recovery revokes credentials.
-- An overlapping credential row lock can abort one transaction; it cannot bypass the contact lock.
create function private.serialize_customer_session_creation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.cpf,0));
  return new;
end; $$;
revoke all on function private.serialize_customer_session_creation() from public,anon,authenticated;
create trigger customer_sessions_contact_serialization before insert on public.customer_sessions for each row execute function private.serialize_customer_session_creation();

-- Issuers that include recipients in their payload acquire this lock before reading those recipients too.
create function private.serialize_customer_link_creation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_cpf text;
begin
  select c.cpf into v_cpf from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where s.id = new.sale_id;
  if v_cpf is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_cpf,0));
  return new;
end; $$;
revoke all on function private.serialize_customer_link_creation() from public,anon,authenticated;
create trigger customer_portal_links_contact_serialization before insert on public.customer_portal_links for each row execute function private.serialize_customer_link_creation();
create trigger payment_links_contact_serialization before insert on public.payment_links for each row execute function private.serialize_customer_link_creation();

-- Follow an authorized LGPD anonymization; do not retain former recipients in the new private history.
create function private.anonymize_customer_contact_history()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.full_name = 'Titular anonimizado' and old.full_name is distinct from new.full_name and new.phone = '' and new.email = '' then
    delete from public.customer_verified_contacts where cpf = new.cpf;
    update public.customer_contact_changes set old_contacts = '[]',new_value = '[anonimizado]',channel = coalesce(channel,'phone'),
      code_hash = repeat('0',64),old_code_hash = null,recovery_token_hash = null,
      session_hash = case when actor_id is null then repeat('0',64) else null end,
      reason = case when actor_id is not null then '[anonimizado]' end,evidence_reference = case when actor_id is not null then '[anonimizado]' end,
      status = case when status = 'verified' then 'verified' else 'cancelled' end,expires_at = now(),finished_at = coalesce(finished_at,now()) where cpf = new.cpf;
  end if;
  return new;
end; $$;
revoke all on function private.anonymize_customer_contact_history() from public,anon,authenticated;
create trigger customers_anonymize_contact_history after update of full_name on public.customers for each row execute function private.anonymize_customer_contact_history();
