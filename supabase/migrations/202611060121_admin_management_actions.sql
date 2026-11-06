-- Administrative corrections preserve original submissions and every change in an operator-only log.
create table public.admin_management_history (
  id uuid primary key default gen_random_uuid(),
  entity text not null check (entity in ('signup', 'material', 'lgpd', 'holiday', 'announcement', 'customer_announcement')),
  entity_id text not null,
  operation text not null,
  reason text,
  before_data jsonb,
  after_data jsonb,
  actor_id uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index admin_management_history_entity_idx on public.admin_management_history(entity, entity_id, created_at desc);
alter table public.admin_management_history enable row level security;
revoke all on public.admin_management_history from anon, authenticated;
grant select on public.admin_management_history to authenticated;
create policy admin_management_history_read on public.admin_management_history for select to authenticated using ((select private.is_operator()));
create function private.audit_admin_management() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.audit_events(actor_id, event_type, details) values(new.actor_id, 'management.' || new.entity || '.' || new.operation,
    jsonb_build_object('entity_id', new.entity_id, 'history_id', new.id, 'reason', new.reason));
  return new;
end; $$;
create trigger admin_management_audit after insert on public.admin_management_history for each row execute function private.audit_admin_management();
revoke all on function private.audit_admin_management() from public, anon, authenticated;

alter table public.store_signup_requests drop constraint store_signup_requests_status_check;
alter table public.store_signup_requests add constraint store_signup_requests_status_check check (status in ('pending', 'approved', 'rejected', 'needs_correction'));
alter table public.store_signup_requests drop constraint store_signup_requests_origin_check;
alter table public.store_signup_requests add constraint store_signup_requests_origin_check check (origin in ('link', 'site', 'revision'));
alter table public.store_signup_requests add column parent_request_id uuid references public.store_signup_requests(id);
alter table public.store_signup_invites add column parent_request_id uuid references public.store_signup_requests(id);
create index store_signup_parent_idx on public.store_signup_requests(parent_request_id) where parent_request_id is not null;
create index store_signup_invite_parent_idx on public.store_signup_invites(parent_request_id) where parent_request_id is not null;
create unique index store_signup_one_pending_revision_idx on public.store_signup_requests(parent_request_id) where parent_request_id is not null and status in ('pending', 'needs_correction');

-- All existing public submission validation, document reservations and rate limits remain in force.
create function private.link_signup_revision() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_parent uuid;
begin
  select parent_request_id into v_parent from public.store_signup_invites where id = new.invite_id;
  if v_parent is not null then
    perform 1 from public.store_signup_requests where id = v_parent and status = 'needs_correction' for update;
    if not found then raise exception 'correction no longer available' using errcode = '22023'; end if;
    new.parent_request_id := v_parent;
    -- The prior request becomes closed history; its original data and review reason are retained.
    update public.store_signup_requests set status = 'rejected' where id = v_parent;
    insert into public.admin_management_history(entity, entity_id, operation, after_data)
    values ('signup', v_parent::text, 'revision_received', jsonb_build_object('revision_id', new.id));
  end if;
  return new;
end; $$;
create trigger store_signup_revision_link before insert on public.store_signup_requests for each row execute function private.link_signup_revision();

create function public.return_store_signup_for_correction(p_id uuid, p_reason text, p_token_hash text) returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.store_signup_requests;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 500 or coalesce(p_token_hash, '') !~ '^[0-9a-f]{64}$' then raise exception 'invalid correction' using errcode = '22023'; end if;
  select * into v_row from public.store_signup_requests where id = p_id for update;
  if not found or v_row.status not in ('pending', 'rejected', 'needs_correction') then raise exception 'invalid request state' using errcode = '22023'; end if;
  if exists(select 1 from public.store_signup_requests where parent_request_id = p_id and status in ('pending', 'needs_correction')) then raise exception 'revision already pending' using errcode = '22023'; end if;
  update public.store_signup_invites set revoked_at = now() where parent_request_id = p_id and used_at is null and revoked_at is null;
  update public.store_signup_requests set status = 'needs_correction', reason = trim(p_reason), reviewed_at = now(), reviewed_by = (select auth.uid()) where id = p_id;
  insert into public.store_signup_invites(token_hash, label, created_by, expires_at, parent_request_id)
  values(p_token_hash, 'Correção de cadastro', (select auth.uid()), now() + interval '7 days', p_id);
  insert into public.admin_management_history(entity, entity_id, operation, reason, before_data, actor_id)
  values('signup', p_id::text, 'returned', trim(p_reason), to_jsonb(v_row), (select auth.uid()));
  insert into public.audit_events(actor_id, event_type, details) values((select auth.uid()), 'store.signup_returned', jsonb_build_object('request_id', p_id, 'reason', trim(p_reason)));
end; $$;

create function public.reanalyze_store_signup(p_id uuid, p_reason text, p_document_path text default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_row public.store_signup_requests; v_id uuid; v_data jsonb;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 500 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_row from public.store_signup_requests where id = p_id for update;
  if not found or v_row.status <> 'rejected' then raise exception 'rejected request required' using errcode = '22023'; end if;
  v_data := v_row.data;
  if coalesce(v_row.data->>'person_type', 'pj') = 'pj' then
    if coalesce(p_document_path, '') !~ '^signup/[0-9a-f-]{36}[.](jpg|png|pdf)$' or p_document_path = v_row.data->>'cnpj_card_object_path'
      or not exists(select 1 from storage.objects where bucket_id = 'store-registration-documents' and name = p_document_path)
      or exists(select 1 from public.store_signup_requests where data->>'cnpj_card_object_path' = p_document_path)
      then raise exception 'new document copy required: return for correction' using errcode = '22023'; end if;
    perform 1 from public.store_signup_document_uploads where object_path = p_document_path and cleanup_claimed_at is null and created_at > now() - interval '1 hour' for update;
    if not found then raise exception 'document reservation required' using errcode = '22023'; end if;
    v_data := jsonb_set(v_data, '{cnpj_card_object_path}', to_jsonb(p_document_path));
  end if;
  if exists(select 1 from public.store_signup_requests where parent_request_id = p_id) then raise exception 'revision already exists' using errcode = '22023'; end if;
  insert into public.store_signup_requests(data, origin, parent_request_id) values(v_data, 'revision', p_id) returning id into v_id;
  delete from public.store_signup_document_uploads where object_path = p_document_path;
  insert into public.admin_management_history(entity, entity_id, operation, reason, before_data, after_data, actor_id)
  values('signup', p_id::text, 'reanalyzed', trim(p_reason), to_jsonb(v_row), jsonb_build_object('revision_id', v_id), (select auth.uid()));
  return v_id;
end; $$;

-- A file is removed only after the publication is hidden. Failed Storage cleanup is retryable.
alter table public.marketing_materials add column deletion_pending boolean not null default false;
create table public.marketing_material_cleanup (
  object_path text primary key,
  material_id uuid not null,
  eligible_after timestamptz not null default now(),
  upload_reservation boolean not null default false,
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);
create index marketing_material_cleanup_material_idx on public.marketing_material_cleanup(material_id);
alter table public.marketing_material_cleanup enable row level security;
revoke all on public.marketing_material_cleanup from anon, authenticated;
grant select on public.marketing_material_cleanup to authenticated;
create policy marketing_material_cleanup_read on public.marketing_material_cleanup for select to authenticated using ((select private.is_operator()));

create function public.reserve_marketing_material_replacement(p_id uuid, p_path text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  perform 1 from public.marketing_materials where id = p_id and not deletion_pending for update;
  if not found or coalesce(p_path, '') !~ '^materiais/[0-9a-f-]{36}[.](png|jpg|webp|pdf|mp4)$' then raise exception 'invalid replacement' using errcode = '22023'; end if;
  if exists(select 1 from storage.objects where bucket_id = 'marketing-materials' and name = p_path) then raise exception 'path already used' using errcode = '22023'; end if;
  insert into public.marketing_material_cleanup(object_path, material_id, eligible_after, upload_reservation) values(p_path, p_id, now() + interval '1 hour', true);
end; $$;

create function public.edit_marketing_material(p_id uuid, p_data jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.marketing_materials; v_path text; v_object storage.objects;
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  select * into v_row from public.marketing_materials where id = p_id for update;
  if not found or v_row.deletion_pending then raise exception 'material unavailable' using errcode = '22023'; end if;
  v_path := coalesce(nullif(p_data->>'object_path', ''), v_row.object_path);
  if v_path <> v_row.object_path then
    perform 1 from public.marketing_material_cleanup where object_path = v_path and material_id = p_id and upload_reservation and eligible_after > now() and claimed_at is null for update;
    if not found then raise exception 'replacement reservation required' using errcode = '22023'; end if;
    select * into v_object from storage.objects where bucket_id = 'marketing-materials' and name = v_path;
    if not found or v_object.owner_id is distinct from (select auth.uid())::text then raise exception 'uploaded file required' using errcode = '22023'; end if;
    if (v_object.metadata->>'size')::bigint is distinct from (p_data->>'size')::bigint or v_object.metadata->>'mimetype' is distinct from p_data->>'mime_type' then raise exception 'file metadata mismatch' using errcode = '22023'; end if;
    delete from public.marketing_material_cleanup where object_path = v_path;
    insert into public.marketing_material_cleanup(object_path, material_id) values(v_row.object_path, p_id);
  end if;
  update public.marketing_materials set title = trim(p_data->>'title'), kind = p_data->>'kind', description = nullif(trim(p_data->>'description'), ''), caption = nullif(trim(p_data->>'caption'), ''),
    audience = p_data->>'audience', segment = case when p_data->>'audience' = 'segment' then nullif(p_data->>'segment', '') end,
    store_id = case when p_data->>'audience' = 'store' then (p_data->>'store_id')::uuid end,
    starts_on = nullif(p_data->>'starts_on', '')::date, ends_on = nullif(p_data->>'ends_on', '')::date, object_path = v_path,
    mime_type = case when v_path <> v_row.object_path then p_data->>'mime_type' else mime_type end,
    file_size_bytes = case when v_path <> v_row.object_path then (p_data->>'size')::bigint else file_size_bytes end where id = p_id;
  insert into public.admin_management_history(entity, entity_id, operation, before_data, after_data, actor_id)
  values('material', p_id::text, 'updated', to_jsonb(v_row), (select to_jsonb(m) from public.marketing_materials m where id = p_id), (select auth.uid()));
end; $$;

create function public.begin_marketing_material_deletion(p_id uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.marketing_materials;
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_row from public.marketing_materials where id = p_id for update;
  if not found then raise exception 'material not found' using errcode = 'P0002'; end if;
  update public.marketing_materials set active = false, deletion_pending = true where id = p_id;
  insert into public.marketing_material_cleanup(object_path, material_id) values(v_row.object_path, p_id) on conflict do nothing;
  insert into public.admin_management_history(entity, entity_id, operation, reason, before_data, actor_id)
  values('material', p_id::text, 'deletion_started', trim(p_reason), to_jsonb(v_row), (select auth.uid()));
end; $$;

create function public.claim_marketing_material_cleanup(p_id uuid) returns text language plpgsql security definer set search_path = '' as $$
declare v_path text;
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  perform 1 from public.marketing_materials where id = p_id for update;
  if not found then raise exception 'material not found' using errcode = 'P0002'; end if;
  select object_path into v_path from public.marketing_material_cleanup where material_id = p_id and eligible_after <= now()
    and (claimed_at is null or claimed_at < now() - interval '5 minutes') order by created_at limit 1 for update;
  if v_path is not null then update public.marketing_material_cleanup set claimed_at = now() where object_path = v_path; end if;
  return v_path;
end; $$;

create function public.finish_marketing_material_cleanup(p_id uuid, p_path text, p_success boolean default true) returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.marketing_materials;
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  select * into v_row from public.marketing_materials where id = p_id for update;
  if not found then raise exception 'material not found' using errcode = 'P0002'; end if;
  if not p_success then
    update public.marketing_material_cleanup set claimed_at = null where material_id = p_id and object_path = p_path;
    return;
  end if;
  if exists(select 1 from storage.objects where bucket_id = 'marketing-materials' and name = p_path) then raise exception 'storage deletion not confirmed' using errcode = '22023'; end if;
  if v_row.object_path = p_path and not v_row.deletion_pending then raise exception 'current file must be preserved' using errcode = '22023'; end if;
  delete from public.marketing_material_cleanup where material_id = p_id and object_path = p_path and eligible_after <= now() and claimed_at is not null;
  if not found then raise exception 'cleanup not requested' using errcode = '22023'; end if;
  if v_row.deletion_pending and not exists(select 1 from public.marketing_material_cleanup where material_id = p_id) then
    delete from public.marketing_materials where id = p_id;
    insert into public.admin_management_history(entity, entity_id, operation, before_data, actor_id) values('material', p_id::text, 'deleted', to_jsonb(v_row), (select auth.uid()));
  end if;
end; $$;

-- Prevent the legacy activation form from reviving a publication while its file is being removed.
alter table public.marketing_materials add constraint marketing_materials_deletion_inactive check (not deletion_pending or not active);
revoke update on public.marketing_materials from authenticated;
grant update(title, starts_on, ends_on, audience, segment, store_id, active) on public.marketing_materials to authenticated;

create function public.edit_store_announcement(p_id uuid, p_title text, p_body text, p_visible_from timestamptz, p_audience text, p_segment text, p_store_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.store_announcements;
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  select * into v_row from public.store_announcements where id = p_id for update;
  if not found then raise exception 'announcement not found' using errcode = 'P0002'; end if;
  if v_row.cancelled_at is not null then raise exception 'cancelled announcement' using errcode = '22023'; end if;
  if p_audience is not null and (v_row.notified_at is not null or v_row.visible_from <= now()) then raise exception 'audience already published' using errcode = '22023'; end if;
  perform public.update_store_announcement(p_id, p_title, p_body, p_visible_from);
  if p_audience is not null then
    update public.store_announcements set audience = p_audience, segment = case when p_audience = 'segment' then p_segment end,
      store_id = case when p_audience = 'store' then p_store_id end where id = p_id;
  end if;
  insert into public.admin_management_history(entity, entity_id, operation, before_data, actor_id) values('announcement', p_id::text, 'updated', to_jsonb(v_row), (select auth.uid()));
end; $$;

create function public.edit_customer_announcement(p_id uuid, p_title text, p_body text, p_visible_from timestamptz, p_visible_until timestamptz, p_tone text) returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.customer_announcements;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  select * into v_row from public.customer_announcements where id = p_id for update;
  if not found then raise exception 'announcement not found' using errcode = 'P0002'; end if;
  perform public.update_customer_announcement(p_id, p_title, p_body, p_visible_from, p_visible_until);
  update public.customer_announcements set tone = p_tone where id = p_id;
  insert into public.admin_management_history(entity, entity_id, operation, before_data, actor_id) values('customer_announcement', p_id::text, 'updated', to_jsonb(v_row), (select auth.uid()));
end; $$;

create function public.duplicate_admin_announcement(p_id uuid, p_customer boolean, p_visible_from timestamptz) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_customer public.customer_announcements; v_store public.store_announcements; v_id uuid;
begin
  if not (select private.is_operator()) or (p_customer and not (select private.operator_can('admin'))) then raise exception 'operator required' using errcode = '42501'; end if;
  if p_visible_from is null or p_visible_from <= now() then raise exception 'future schedule required' using errcode = '22023'; end if;
  if p_customer then
    select * into v_customer from public.customer_announcements where id = p_id;
    if not found then raise exception 'announcement not found' using errcode = 'P0002'; end if;
    insert into public.customer_announcements(title, body, tone, visible_from, created_by) values(v_customer.title, v_customer.body, v_customer.tone, p_visible_from, (select auth.uid())) returning id into v_id;
  else
    select * into v_store from public.store_announcements where id = p_id;
    if not found then raise exception 'announcement not found' using errcode = 'P0002'; end if;
    v_id := public.create_scheduled_announcement(v_store.title, v_store.body, v_store.audience, v_store.segment, v_store.store_id, p_visible_from);
  end if;
  insert into public.admin_management_history(entity, entity_id, operation, after_data, actor_id) values(case when p_customer then 'customer_announcement' else 'announcement' end, p_id::text, 'duplicated', jsonb_build_object('new_id', v_id), (select auth.uid()));
  return v_id;
end; $$;

create function public.edit_holiday(p_original_day date, p_day date, p_name text) returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.holidays;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  if p_day is null or length(trim(coalesce(p_name, ''))) not between 2 and 80 then raise exception 'invalid holiday' using errcode = '22023'; end if;
  select * into v_row from public.holidays where day = p_original_day for update;
  if not found then raise exception 'holiday not found' using errcode = 'P0002'; end if;
  update public.holidays set day = p_day, name = trim(p_name) where day = p_original_day;
  insert into public.admin_management_history(entity, entity_id, operation, before_data, after_data, actor_id) values('holiday', p_day::text, 'updated', to_jsonb(v_row), jsonb_build_object('day', p_day, 'name', trim(p_name)), (select auth.uid()));
end; $$;

-- Initial identity/date/deadline and answers remain in the history, including existing close actions.
create function private.log_lgpd_management() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.created_at is distinct from old.created_at or new.due_on is distinct from old.due_on or new.created_by is distinct from old.created_by or new.source is distinct from old.source then raise exception 'original request metadata is immutable' using errcode = '22023'; end if;
  if (to_jsonb(new) - 'alerted_on') is not distinct from (to_jsonb(old) - 'alerted_on') then return new; end if;
  insert into public.admin_management_history(entity, entity_id, operation, reason, before_data, after_data, actor_id)
  values('lgpd', old.id::text, case when new.status = 'open' and old.status <> 'open' then 'reopened' when new.status <> old.status then 'resolved' else 'corrected' end,
    nullif(current_setting('app.admin_management_reason', true), ''), to_jsonb(old), to_jsonb(new), (select auth.uid()));
  return new;
end; $$;
create trigger lgpd_management_history before update on public.lgpd_requests for each row execute function private.log_lgpd_management();
revoke update on public.lgpd_requests from authenticated;
grant update(status, resolution, resolved_at) on public.lgpd_requests to authenticated;

create function public.correct_lgpd_request(p_id uuid, p_kind text, p_channel text, p_note text, p_reason text, p_reopen boolean, p_cpf text default null) returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.lgpd_requests;
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_row from public.lgpd_requests where id = p_id for update;
  if not found then raise exception 'request not found' using errcode = 'P0002'; end if;
  if p_reopen and v_row.status = 'open' then raise exception 'already open' using errcode = '22023'; end if;
  -- A customer-authored request is an original document; only operator registration fields can change.
  if not p_reopen and v_row.source = 'cliente' then raise exception 'customer request is immutable' using errcode = '22023'; end if;
  if p_cpf is not null and (p_cpf !~ '^[0-9]{11}$' or not private.valid_cpf(p_cpf)) then raise exception 'invalid cpf' using errcode = '22023'; end if;
  perform set_config('app.admin_management_reason', trim(p_reason), true);
  if p_reopen then
    update public.lgpd_requests set status = 'open', resolved_at = null where id = p_id;
  else
    update public.lgpd_requests set cpf = coalesce(p_cpf, cpf), kind = p_kind, channel = nullif(trim(p_channel), ''), note = nullif(trim(p_note), '') where id = p_id;
  end if;
end; $$;

-- Serializes new template versions; historical templates never receive UPDATE or DELETE privileges.
create or replace function public.save_contract_template(p_body text) returns integer language plpgsql security definer set search_path = '' as $$
declare v_version integer;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  if p_body is null or length(trim(p_body)) not between 50 and 50000 then raise exception 'invalid template' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(20261106, 121);
  select coalesce(max(version), 0) + 1 into v_version from public.contract_templates;
  insert into public.contract_templates(version, body, created_by) values(v_version, trim(p_body), (select auth.uid()));
  insert into public.audit_events(actor_id, event_type, details) values((select auth.uid()), 'contract.template_saved', jsonb_build_object('version', v_version));
  return v_version;
end; $$;

revoke all on function private.link_signup_revision(), private.log_lgpd_management() from public, anon, authenticated;
revoke all on function public.reserve_marketing_material_replacement(uuid,text) from public, anon;
grant execute on function public.reserve_marketing_material_replacement(uuid,text) to authenticated;
revoke all on function public.claim_marketing_material_cleanup(uuid) from public, anon;
grant execute on function public.claim_marketing_material_cleanup(uuid) to authenticated;
revoke all on function public.return_store_signup_for_correction(uuid,text,text), public.reanalyze_store_signup(uuid,text,text), public.edit_marketing_material(uuid,jsonb), public.begin_marketing_material_deletion(uuid,text), public.finish_marketing_material_cleanup(uuid,text,boolean), public.edit_store_announcement(uuid,text,text,timestamptz,text,text,uuid), public.edit_customer_announcement(uuid,text,text,timestamptz,timestamptz,text), public.duplicate_admin_announcement(uuid,boolean,timestamptz), public.edit_holiday(date,date,text), public.correct_lgpd_request(uuid,text,text,text,text,boolean,text) from public, anon;
grant execute on function public.return_store_signup_for_correction(uuid,text,text), public.reanalyze_store_signup(uuid,text,text), public.edit_marketing_material(uuid,jsonb), public.begin_marketing_material_deletion(uuid,text), public.finish_marketing_material_cleanup(uuid,text,boolean), public.edit_store_announcement(uuid,text,text,timestamptz,text,text,uuid), public.edit_customer_announcement(uuid,text,text,timestamptz,timestamptz,text), public.duplicate_admin_announcement(uuid,boolean,timestamptz), public.edit_holiday(date,date,text), public.correct_lgpd_request(uuid,text,text,text,text,boolean,text) to authenticated;
