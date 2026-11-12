-- Chat attachments, automatic message test send, undo of list settings, store logo on the
-- public form and paged "fichas enviadas" for the street team.

-- ---------------------------------------------------------------------------------------------
-- 1. Files in the application chat (store <-> analyst). Private bucket, no storage policies: only
-- the server (after the session proved access) writes and signs URLs. Object keys never carry CPF:
-- <store_id>/<application_id>/<uuid>.<ext>.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('application-chat', 'application-chat', false, 10485760, array['image/png', 'image/jpeg', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create table public.application_message_attachments (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.application_messages(id) on delete cascade,
  application_id uuid not null,
  store_id uuid not null,
  object_path text not null unique check (object_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|pdf)$'),
  mime_type text not null check (mime_type in ('image/png', 'image/jpeg', 'application/pdf')),
  file_size_bytes bigint not null check (file_size_bytes between 1 and 10485760),
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint application_message_attachments_same_store foreign key (application_id, store_id) references public.applications(id, store_id),
  constraint application_message_attachments_path_scope check (left(object_path, 73) = store_id::text || '/' || application_id::text)
);
create index application_message_attachments_app_idx on public.application_message_attachments (application_id, created_at);
create index application_message_attachments_message_idx on public.application_message_attachments (message_id);
alter table public.application_message_attachments enable row level security;
revoke all on public.application_message_attachments from anon, authenticated;
grant select on public.application_message_attachments to authenticated;
-- Same readers as the messages: operators, and the application's store (all of it, or the member who created it).
create policy application_message_attachments_read on public.application_message_attachments for select to authenticated using (
  (select private.is_operator())
  or (store_id = (select private.current_store_id()) and (
    (select private.store_sees_all())
    or exists (select 1 from public.applications a where a.id = application_message_attachments.application_id and a.created_by = (select auth.uid()))))
);

-- Registers a file the server already stored, as a chat message. Same access and rate rules as
-- post_application_message; the path must sit in this application's folder.
create function public.post_application_attachment(p_application_id uuid, p_object_path text, p_mime text, p_size bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_app public.applications;
  v_side text;
  v_body constant text := 'Arquivo anexado.';
  v_message uuid;
  v_id uuid;
begin
  select * into v_app from public.applications where id = p_application_id;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  if (select private.is_operator()) then
    v_side := 'operator';
  elsif v_app.store_id = (select private.current_store_id())
    and ((select private.store_sees_all()) or v_app.created_by = (select auth.uid())) then
    v_side := 'store';
  else
    raise exception 'access denied' using errcode = '42501';
  end if;
  if p_object_path is null or left(p_object_path, 74) <> v_app.store_id::text || '/' || v_app.id::text || '/' then
    raise exception 'invalid path' using errcode = '22023';
  end if;
  if (select count(*) from public.application_messages where author_id = (select auth.uid()) and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'too many messages' using errcode = '54000';
  end if;
  if (select count(*) from public.application_message_attachments where application_id = v_app.id) >= 50 then
    raise exception 'too many attachments' using errcode = '22023';
  end if;
  insert into public.application_messages (application_id, store_id, author_id, author_side, body)
  values (v_app.id, v_app.store_id, (select auth.uid()), v_side, v_body) returning id into v_message;
  insert into public.application_message_attachments (message_id, application_id, store_id, object_path, mime_type, file_size_bytes, uploaded_by)
  values (v_message, v_app.id, v_app.store_id, p_object_path, p_mime, p_size, (select auth.uid())) returning id into v_id;
  if v_side = 'operator' then
    perform private.notify_store(v_app.store_id, 'application.message', '/loja/solicitacoes/' || v_app.id, v_app.id,
      jsonb_build_object('preview', left(v_body, 120), 'protocol', v_app.protocol));
  else
    perform private.notify_operators(v_app.store_id, 'application.message', '/operador/solicitacoes/' || v_app.id, v_app.id,
      jsonb_build_object('preview', left(v_body, 120), 'protocol', v_app.protocol));
  end if;
  return v_id;
end; $$;
revoke all on function public.post_application_attachment(uuid, text, text, bigint) from public, anon;
grant execute on function public.post_application_attachment(uuid, text, text, bigint) to authenticated;

-- Old uploads that were never registered (register failed after the upload, removal failed too).
create function public.orphan_application_chat_objects(p_limit integer default 100)
returns table (object_name text)
language sql stable security definer set search_path = '' as $$
  select o.name
  from storage.objects o
  where o.bucket_id = 'application-chat'
    and o.created_at < now() - interval '1 hour'
    and o.name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}[.](png|jpg|pdf)$'
    and not exists (select 1 from public.application_message_attachments a where a.object_path = o.name)
  order by o.created_at
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
$$;
revoke all on function public.orphan_application_chat_objects(integer) from public, anon, authenticated;
grant execute on function public.orphan_application_chat_objects(integer) to service_role;

-- ---------------------------------------------------------------------------------------------
-- 2. "Testar envio" of an automatic message: 5 per hour per administrator. The recipient is
-- always the caller (auth e-mail and verified phone factor), never a customer.
create table public.message_template_tests (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users(id) on delete cascade,
  template_key text not null check (template_key ~ '^(email|whatsapp)_[a-z0-9_]{3,40}$'),
  created_at timestamptz not null default now()
);
create index message_template_tests_actor_idx on public.message_template_tests (actor_id, created_at desc);
alter table public.message_template_tests enable row level security;
revoke all on public.message_template_tests from anon, authenticated;
grant select on public.message_template_tests to authenticated;
create policy message_template_tests_read on public.message_template_tests for select to authenticated
  using (actor_id = (select auth.uid()) and (select private.operator_can('admin')));

create function public.begin_message_template_test(p_key text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text;
  v_phone text;
begin
  if v_uid is null or not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_key is null or p_key !~ '^(email|whatsapp)_[a-z0-9_]{3,40}$' then raise exception 'invalid template' using errcode = '22023'; end if;
  -- One counter per administrator: parallel clicks wait for each other instead of passing the limit together.
  perform pg_advisory_xact_lock(hashtextextended('message_template_test:' || v_uid::text, 0));
  delete from public.message_template_tests where actor_id = v_uid and created_at < now() - interval '1 day';
  if (select count(*) from public.message_template_tests where actor_id = v_uid and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'too many tests' using errcode = '54000';
  end if;
  insert into public.message_template_tests (actor_id, template_key) values (v_uid, p_key);
  select u.email into v_email from auth.users u where u.id = v_uid;
  select f.phone into v_phone from auth.mfa_factors f
  where f.user_id = v_uid and f.factor_type = 'phone' and f.status = 'verified'
  order by f.created_at desc limit 1;
  return jsonb_build_object('email', nullif(v_email, ''), 'phone', nullif(v_phone, ''));
end; $$;
revoke all on function public.begin_message_template_test(text) from public, anon;
grant execute on function public.begin_message_template_test(text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Settings undo also covers the list/JSON settings the history records. 2FA (require_operator_mfa)
-- and automatic approval on/off stay out. Lists are checked again with the same rules as their forms.
create or replace function public.revert_platform_settings(p_event uuid, p_keys text[])
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_allowed constant text[] := array[
    'default_addon_rate_bps', 'default_weekly_rate_bps', 'default_fortnightly_rate_bps',
    'commission_rate_bps', 'monthly_fee_cents', 'setup_fee_cents', 'trial_days', 'setup_block_days',
    'beneficiary_legal_name', 'beneficiary_cnpj', 'beneficiary_address', 'support_phone', 'support_email',
    'late_fee_bps', 'late_interest_monthly_bps', 'reminder_days_before', 'max_installments', 'approval_valid_days',
    'auto_approve_max_cents', 'auto_approve_min_paid', 'agreement_max_discount_bps', 'notice_text', 'notice_until',
    'hours_start', 'hours_end', 'operation_goal_cents', 'payout_daily_batch', 'payout_batch_min_cents',
    'agreement_offers_enabled', 'agreement_offer_max_installments', 'agreement_offer_min_part_cents',
    'agreement_offer_max_overdue_days', 'agreement_offer_discount_bps', 'bureau_markup_bps', 'bureau_store_enabled',
    'bureau_reuse_days', 'referral_enabled', 'referral_benefit_text',
    'overdue_reminder_days', 'hours_days', 'max_installments_by_segment',
    'bureau_default_items', 'bureau_quick_items', 'bureau_full_items'];
  v_diff jsonb;
  v_now jsonb;
  v_key text;
  v_old jsonb;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_keys is null or cardinality(p_keys) = 0 or exists (select 1 from unnest(p_keys) as k where k <> all (v_allowed)) then
    raise exception 'invalid setting' using errcode = '22023';
  end if;
  select e.details into v_diff from public.security_events e where e.id = p_event and e.event_type = 'settings.changed';
  if v_diff is null then raise exception 'change not found' using errcode = 'P0002'; end if;
  select to_jsonb(s) into v_now from public.platform_settings s where s.singleton;
  foreach v_key in array p_keys loop
    if not (v_diff ? v_key) or (v_diff -> v_key -> 'para') is distinct from (v_now -> v_key) then
      raise exception 'setting changed again' using errcode = '55000';
    end if;
    v_old := v_diff -> v_key -> 'de';
    -- The column checks cover sizes and ranges; these repeat the rules their own forms enforce.
    if v_key in ('overdue_reminder_days', 'hours_days', 'bureau_default_items', 'bureau_quick_items', 'bureau_full_items')
      and jsonb_typeof(v_old) is distinct from 'array' then
      raise exception 'invalid previous value' using errcode = '22023';
    end if;
    if v_key = 'bureau_default_items' and exists (select 1 from jsonb_array_elements_text(v_old) x
      where not exists (select 1 from public.bureau_items i where i.code = x and 'cpf' = any (i.documents))) then
      raise exception 'invalid previous value' using errcode = '22023';
    end if;
    if v_key in ('bureau_quick_items', 'bureau_full_items') and exists (select 1 from jsonb_array_elements_text(v_old) x
      where not exists (select 1 from public.bureau_items i where i.code = x)) then
      raise exception 'invalid previous value' using errcode = '22023';
    end if;
    if v_key = 'max_installments_by_segment' and (jsonb_typeof(v_old) is distinct from 'object'
      or exists (select 1 from jsonb_each(v_old) e where jsonb_typeof(e.value) <> 'number' or (e.value)::numeric not between 1 and 48 or (e.value)::numeric <> trunc((e.value)::numeric))) then
      raise exception 'invalid previous value' using errcode = '22023';
    end if;
  end loop;
  foreach v_key in array p_keys loop
    execute format(
      'update public.platform_settings set %1$I = (jsonb_populate_record(null::public.platform_settings, jsonb_build_object(%2$L, $1))).%1$I, updated_by = (select auth.uid()), updated_at = now() where singleton',
      v_key, v_key) using (v_diff -> v_key -> 'de');
  end loop;
end;
$function$;

revoke all on function public.revert_platform_settings(uuid, text[]) from public, anon;
grant execute on function public.revert_platform_settings(uuid, text[]) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. Public form header shows the store logo (store-logos is a public bucket; the brand is not sensitive).
create or replace function public.public_store_page(p_slug text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', s.name, 'city', s.city, 'state', s.state, 'segment', s.segment,
    'whatsapp', coalesce(nullif(s.whatsapp, ''), s.phone), 'logo_path', s.logo_path)
  from public.stores s where s.slug = lower(p_slug) and s.active
$$;
revoke all on function public.public_store_page(text) from public;
grant execute on function public.public_store_page(text) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 5. Street team home: forms sent, newest first, "carregar mais" in steps. Same rows and access rule
-- as field_panel().forms; returns up to p_limit + 1 rows so the page knows whether there is more.
create function public.field_forms_page(p_limit integer default 25)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 500);
begin
  if not exists (select 1 from public.field_agents where user_id = (select private.current_field_agent())) then
    raise exception 'field agent required' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(q.f order by q.created_at desc, q.id desc) from (
    select p.created_at, p.id, jsonb_build_object(
      'id', p.id, 'created_at', p.created_at, 'name', p.full_name, 'store', st.name, 'agent', a.full_name,
      'amount_cents', p.amount_cents, 'pre_status', p.status,
      'application_status', ap.status, 'sale_cents', sa.sale_amount_cents, 'sale_status', sa.status) as f
    from public.pre_applications p
    join public.stores st on st.id = p.store_id
    join public.field_agents a on a.user_id = p.field_agent_id
    left join lateral (
      select x.id, x.status from public.applications x join public.customers c on c.id = x.customer_id
      where x.field_agent_id = p.field_agent_id and x.store_id = p.store_id and c.cpf = p.cpf and x.created_at >= p.created_at and private.field_native_module_access(null,x.id,x.field_agent_id)
      order by x.created_at limit 1) ap on true
    left join public.sales sa on sa.application_id = ap.id
    where private.field_native_module_access(p.id,null,p.field_agent_id)
    order by p.created_at desc, p.id desc
    limit v_limit + 1) q), '[]'::jsonb);
end; $$;
revoke all on function public.field_forms_page(integer) from public, anon;
grant execute on function public.field_forms_page(integer) to authenticated;

notify pgrst, 'reload schema';
