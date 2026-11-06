-- Personal organization never deletes the underlying business record.
alter table public.user_notifications add column archived_at timestamptz;
create index user_notifications_active_idx on public.user_notifications(user_id, created_at desc) where archived_at is null;

create function public.manage_own_notifications(p_ids uuid[], p_action text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer; v_expected integer;
begin
  if not ((select private.is_operator()) or (select private.current_store_id()) is not null) then raise exception 'access denied' using errcode='42501'; end if;
  if p_action is null or p_action not in ('read','unread','archive','restore') or coalesce(cardinality(p_ids),0) not between 1 and 200 then raise exception 'invalid selection' using errcode='22023'; end if;
  select count(distinct x) into v_expected from unnest(p_ids) x;
  perform id from public.user_notifications where id=any(p_ids) and user_id=(select auth.uid()) for update;
  if (select count(*) from public.user_notifications where id=any(p_ids) and user_id=(select auth.uid()))<>v_expected then raise exception 'notification not found' using errcode='42501'; end if;
  update public.user_notifications set
    read_at=case when p_action='read' then now() when p_action='unread' then null else read_at end,
    archived_at=case when p_action='archive' then now() when p_action='restore' then null else archived_at end
  where id=any(p_ids) and user_id=(select auth.uid());
  get diagnostics v_count=row_count;
  return v_count;
end $$;
revoke all on function public.manage_own_notifications(uuid[],text) from public,anon;
grant execute on function public.manage_own_notifications(uuid[],text) to authenticated;

-- The customer uses a separate, token-checked identity; never grant these tables to anon.
create table public.customer_activity_preferences(
  cpf text not null check(cpf ~ '^[0-9]{11}$'),
  event_key text not null check(length(event_key) between 3 and 100),
  event_at timestamptz not null,
  read_at timestamptz,
  archived_at timestamptz,
  primary key(cpf,event_key)
);
alter table public.customer_activity_preferences enable row level security;
revoke all on public.customer_activity_preferences from public,anon,authenticated;
create policy customer_activity_preferences_no_direct_access on public.customer_activity_preferences for all to authenticated using(false) with check(false);

create function public.customer_activity_preferences(p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_cpf text:=private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return coalesce((select jsonb_agg(to_jsonb(t)) from(select event_key,event_at,read_at,archived_at from public.customer_activity_preferences where cpf=v_cpf order by event_at desc limit 2000)t),'[]'::jsonb);
end $$;

create function public.customer_manage_activity(p_token text,p_key text,p_action text,p_event_at timestamptz)
returns text language plpgsql security definer set search_path='' as $$
declare v_cpf text:=private.customer_session_cpf(p_token); v_id uuid; v_exists boolean:=false; v_event_at timestamptz;
begin
  if v_cpf is null then return 'invalid_session'; end if;
  if p_action is null or p_action not in('read','unread','archive','restore') or coalesce(p_key,'') !~ '^[ckprna]-[0-9a-f-]{36}(-[0-9]{1,3})?$' or (left(p_key,2)<>'p-' and length(p_key)<>38) then return 'invalid'; end if;
  begin v_id:=substring(p_key from 3 for 36)::uuid; exception when invalid_text_representation then return 'invalid'; end;
  if left(p_key,2) in('c-','k-','p-') then
    select exists(select 1 from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id where s.id=v_id and c.cpf=v_cpf) into v_exists;
    if left(p_key,2)='p-' and (p_key !~ '^p-[0-9a-f-]{36}-[0-9]{1,3}$' or not exists(select 1 from public.installments where sale_id=v_id and installment_number=substring(p_key from 40)::integer and paid_at is not null)) then return 'not_found'; end if;
    if left(p_key,2)='c-' then select created_at into v_event_at from public.sales where id=v_id;
    elsif left(p_key,2)='k-' then select accepted_at into v_event_at from public.sale_contracts where sale_id=v_id;
    else select paid_at into v_event_at from public.installments where sale_id=v_id and installment_number=substring(p_key from 40)::integer; end if;
  elsif left(p_key,2)='r-' then
    select responded_at into v_event_at from public.customer_requests where id=v_id and cpf=v_cpf;
    v_exists:=found;
  elsif left(p_key,2)='n-' then
    select created_at into v_event_at from public.customer_notices where id=v_id and cpf=v_cpf;
    v_exists:=found;
  elsif left(p_key,2)='a-' then
    select visible_from into v_event_at from public.customer_announcements where id=v_id and visible_from<=now() and (visible_until is null or visible_until>now());
    v_exists:=found;
  end if;
  if not v_exists or v_event_at is null then return 'not_found'; end if;
  if p_event_at is null or p_event_at is distinct from v_event_at then return 'stale'; end if;
  insert into public.customer_activity_preferences(cpf,event_key,event_at,read_at,archived_at)
  values(v_cpf,p_key,v_event_at,case when p_action='read' then now() end,case when p_action='archive' then now() end)
  on conflict(cpf,event_key) do update set
    read_at=case when p_action='read' then now() when p_action='unread' or customer_activity_preferences.event_at is distinct from excluded.event_at then null else customer_activity_preferences.read_at end,
    archived_at=case when p_action='archive' then now() when p_action='restore' or customer_activity_preferences.event_at is distinct from excluded.event_at then null else customer_activity_preferences.archived_at end,
    event_at=excluded.event_at;
  return 'ok';
end $$;
revoke all on function public.customer_activity_preferences(text),public.customer_manage_activity(text,text,text,timestamptz) from public;
grant execute on function public.customer_activity_preferences(text),public.customer_manage_activity(text,text,text,timestamptz) to anon,authenticated;

-- Append-only conversation: keep previous answers instead of replacing their evidence.
alter table public.customer_requests drop constraint customer_requests_status_check;
alter table public.customer_requests add constraint customer_requests_status_check check(status in('open','answered','closed','cancelled'));
create table public.customer_request_events(
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.customer_requests(id),
  actor_kind text not null check(actor_kind in('customer','operator','system')),
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null check(event_type in('message','answer','closed','reopened','cancelled')),
  body text check(body is null or length(body)<=2000),
  created_at timestamptz not null default now()
);
create index customer_request_events_request_idx on public.customer_request_events(request_id,created_at,id);
alter table public.customer_request_events enable row level security;
revoke all on public.customer_request_events from public,anon,authenticated;
grant select on public.customer_request_events to authenticated;
create policy customer_request_events_operator_read on public.customer_request_events for select to authenticated using((select private.is_operator()));
insert into public.customer_request_events(request_id,actor_kind,actor_id,event_type,body,created_at)
select id,'operator',responded_by,'answer',response,coalesce(responded_at,created_at) from public.customer_requests where response is not null;

create function private.record_customer_request_change()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.response is not null and (new.response is distinct from old.response or new.responded_at is distinct from old.responded_at) then
    insert into public.customer_request_events(request_id,actor_kind,actor_id,event_type,body) values(new.id,'operator',new.responded_by,'answer',new.response);
  end if;
  if new.status is distinct from old.status and new.status in('closed','cancelled') then
    insert into public.customer_request_events(request_id,actor_kind,actor_id,event_type) values(new.id,case when new.status='cancelled' then 'customer' else 'operator' end,(select auth.uid()),new.status);
  elsif new.status='open' and old.status in('closed','answered','cancelled') then
    insert into public.customer_request_events(request_id,actor_kind,actor_id,event_type) values(new.id,case when (select private.is_operator()) then 'operator' else 'customer' end,(select auth.uid()),'reopened');
  end if;
  return new;
end $$;
revoke all on function private.record_customer_request_change() from public,anon,authenticated;
create trigger customer_requests_record_changes after update on public.customer_requests for each row execute function private.record_customer_request_change();

create or replace function public.answer_customer_request(p_id uuid,p_response text,p_close boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.customer_requests;
begin
  if not(select private.is_operator()) then raise exception 'operator access required' using errcode='42501'; end if;
  if p_response is null or length(trim(p_response)) not between 2 and 2000 then raise exception 'invalid response' using errcode='22023'; end if;
  select * into r from public.customer_requests where id=p_id for update;
  if not found or r.status not in('open','answered') then raise exception 'request not open' using errcode='22023'; end if;
  update public.customer_requests set response=trim(p_response),status=case when p_close then 'closed' else 'answered' end,responded_by=(select auth.uid()),responded_at=now() where id=r.id;
  return jsonb_build_object('cpf',r.cpf,'name',r.customer_name,'phone',(select phone from public.customers where cpf=r.cpf order by updated_at desc limit 1),'email',(select email from public.customers where cpf=r.cpf order by updated_at desc limit 1));
end $$;

create function public.manage_customer_request(p_id uuid,p_action text,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare r public.customer_requests;
begin
  if not(select private.is_operator()) then raise exception 'operator access required' using errcode='42501'; end if;
  if p_action is null or p_action not in('close','reopen') or length(trim(coalesce(p_reason,''))) not between 3 and 300 then raise exception 'invalid reason' using errcode='22023'; end if;
  select * into r from public.customer_requests where id=p_id for update;
  if not found or (p_action='close' and r.status not in('open','answered')) or (p_action='reopen' and r.status not in('closed','cancelled')) then raise exception 'invalid state' using errcode='22023'; end if;
  insert into public.customer_request_events(request_id,actor_kind,actor_id,event_type,body) values(r.id,'operator',(select auth.uid()),'message',trim(p_reason));
  update public.customer_requests set status=case when p_action='close' then 'closed' else 'open' end where id=r.id;
  insert into public.audit_events(store_id,actor_id,event_type,details) values(r.store_id,(select auth.uid()),'customer_request.'||p_action,jsonb_build_object('request_id',r.id,'reason',trim(p_reason)));
end $$;
revoke all on function public.manage_customer_request(uuid,text,text) from public,anon;
grant execute on function public.manage_customer_request(uuid,text,text) to authenticated;

create function public.customer_manage_request(p_token text,p_id uuid,p_action text,p_message text default null)
returns text language plpgsql security definer set search_path='' as $$
declare v_cpf text:=private.customer_session_cpf(p_token); r public.customer_requests;
begin
  if v_cpf is null then return 'invalid_session'; end if;
  select * into r from public.customer_requests where id=p_id and cpf=v_cpf for update;
  if not found then return 'not_found'; end if;
  if p_action='cancel' then
    if r.status<>'open' or r.responded_at is not null then return 'invalid_state'; end if;
    update public.customer_requests set status='cancelled' where id=r.id;
  elsif p_action='comment' then
    if r.status not in('open','answered') or length(trim(coalesce(p_message,''))) not between 3 and 2000 then return 'invalid'; end if;
    if (select count(*) from public.customer_request_events where request_id=r.id and actor_kind='customer' and created_at>now()-interval '1 day')>=20 then return 'too_many'; end if;
    insert into public.customer_request_events(request_id,actor_kind,event_type,body) values(r.id,'customer','message',trim(p_message));
    update public.customer_requests set status='open' where id=r.id;
  else return 'invalid'; end if;
  return 'ok';
end $$;

create or replace function public.customer_request_feedback(p_token text,p_id uuid,p_stars integer,p_reopen boolean,p_message text)
returns text language plpgsql security definer set search_path='' as $$
declare v_cpf text:=private.customer_session_cpf(p_token); r public.customer_requests;
begin
  if v_cpf is null then return 'invalid_session'; end if;
  select * into r from public.customer_requests where id=p_id and cpf=v_cpf for update;
  if not found then return 'not_found'; end if;
  if p_reopen then
    if r.status='open' or length(trim(coalesce(p_message,''))) not between 3 and 1000 then return 'invalid'; end if;
    insert into public.customer_request_events(request_id,actor_kind,event_type,body) values(r.id,'customer','message',trim(p_message));
    update public.customer_requests set status='open' where id=r.id;
  else
    if p_stars is null or p_stars not between 1 and 5 or r.status='open' then return 'invalid'; end if;
    update public.customer_requests set feedback=p_stars where id=r.id;
  end if;
  return 'ok';
end $$;

alter table public.customer_request_attachments add column superseded_by uuid references public.customer_request_attachments(id);

create function public.customer_request_details(p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_cpf text:=private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return jsonb_build_object(
    'events',coalesce((select jsonb_agg(to_jsonb(t)) from(select e.id,e.request_id,e.actor_kind,e.event_type,e.body,e.created_at from public.customer_request_events e join public.customer_requests r on r.id=e.request_id where r.cpf=v_cpf order by e.created_at desc,e.id limit 1000)t),'[]'::jsonb),
    'attachments',coalesce((select jsonb_agg(to_jsonb(t)) from(select a.id,a.request_id,a.mime_type,a.file_size_bytes,a.created_at,a.superseded_by from public.customer_request_attachments a where a.cpf=v_cpf order by a.created_at desc limit 1000)t),'[]'::jsonb));
end $$;

create function public.register_customer_attachment_version(p_token text,p_request_id uuid,p_previous_id uuid,p_object_path text,p_mime text,p_size bigint)
returns text language plpgsql security definer set search_path='' as $$
declare v_cpf text:=private.customer_session_cpf(p_token); v_new uuid;
begin
  if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if v_cpf is null then return 'invalid_session'; end if;
  perform id from public.customer_requests where id=p_request_id and cpf=v_cpf and status<>'cancelled' for update;
  if not found then return 'not_found'; end if;
  if coalesce(p_object_path,'') !~ ('^requests/'||p_request_id::text||'/[0-9a-f-]{36}[.](png|jpg|pdf)$') or p_mime is null or p_mime not in('image/png','image/jpeg','application/pdf') or p_size is null or p_size not between 1 and 10485760 then return 'invalid'; end if;
  if p_previous_id is not null then
    perform id from public.customer_request_attachments where id=p_previous_id and request_id=p_request_id and cpf=v_cpf and superseded_by is null for update;
    if not found then return 'invalid_previous'; end if;
  elsif (select count(*) from public.customer_request_attachments where request_id=p_request_id and superseded_by is null)>=5 then return 'too_many'; end if;
  if (select count(*) from public.customer_request_attachments where request_id=p_request_id)>=20 then return 'too_many'; end if;
  insert into public.customer_request_attachments(request_id,cpf,object_path,mime_type,file_size_bytes) values(p_request_id,v_cpf,p_object_path,p_mime,p_size) returning id into v_new;
  if p_previous_id is not null then update public.customer_request_attachments set superseded_by=v_new where id=p_previous_id; end if;
  insert into public.audit_events(event_type,details) values('customer_attachment.registered',jsonb_build_object('attachment_id',v_new,'request_id',p_request_id,'supersedes',p_previous_id));
  return 'ok';
end $$;
revoke all on function public.register_customer_attachment_version(text,uuid,uuid,text,text,bigint) from public,anon,authenticated;
grant execute on function public.register_customer_attachment_version(text,uuid,uuid,text,text,bigint) to service_role;

create function public.customer_attachment_access(p_token text,p_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare v_cpf text:=private.customer_session_cpf(p_token); a public.customer_request_attachments;
begin
  if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if v_cpf is null then return null; end if;
  select * into a from public.customer_request_attachments where id=p_id and cpf=v_cpf;
  if not found then return null; end if;
  insert into public.audit_events(event_type,details) values('customer_attachment.customer_accessed',jsonb_build_object('attachment_id',a.id,'request_id',a.request_id));
  return a.object_path;
end $$;
revoke all on function public.customer_attachment_access(text,uuid) from public,anon,authenticated;
grant execute on function public.customer_attachment_access(text,uuid) to service_role;
revoke all on function public.customer_manage_request(text,uuid,text,text),public.customer_request_details(text) from public;
grant execute on function public.customer_manage_request(text,uuid,text,text),public.customer_request_details(text) to anon,authenticated;

create table public.operator_report_presets(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check(length(trim(title)) between 2 and 80),
  definition jsonb not null check(jsonb_typeof(definition)='object' and octet_length(definition::text)<=10000 and definition ? 'base' and coalesce(definition->>'base' in('vendas','parcelas','solicitacoes'),false)),
  created_at timestamptz not null default now()
);
alter table public.operator_report_presets enable row level security;
revoke all on public.operator_report_presets from public,anon,authenticated;
grant select on public.operator_report_presets to authenticated;
create policy operator_report_presets_read on public.operator_report_presets for select to authenticated using(user_id=(select auth.uid()) and (select private.is_operator()));
create index operator_report_presets_user_idx on public.operator_report_presets(user_id,created_at desc);

create function public.manage_report_preset(p_action text,p_id uuid default null,p_title text default null,p_definition jsonb default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid; r public.operator_report_presets;
begin
  if not(select private.is_operator()) then raise exception 'operator access required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtext('report_presets:'||(select auth.uid())::text));
  if p_action is null or p_action not in('save','rename','duplicate','delete') then raise exception 'invalid action' using errcode='22023'; end if;
  if p_action<>'delete' and length(trim(coalesce(p_title,''))) not between 2 and 80 then raise exception 'invalid title' using errcode='22023'; end if;
  if p_action<>'save' then
    select * into r from public.operator_report_presets where id=p_id and user_id=(select auth.uid()) for update;
    if not found then raise exception 'preset not found' using errcode='42501'; end if;
  end if;
  if p_action in('save','duplicate') then
    if (select count(*) from public.operator_report_presets where user_id=(select auth.uid()))>=100 then raise exception 'preset limit' using errcode='22023'; end if;
    insert into public.operator_report_presets(user_id,title,definition) values((select auth.uid()),trim(p_title),case when p_action='duplicate' then r.definition else p_definition end) returning id into v_id;
  elsif p_action='rename' then update public.operator_report_presets set title=trim(p_title) where id=r.id returning id into v_id;
  else delete from public.operator_report_presets where id=r.id returning id into v_id; end if;
  return v_id;
end $$;
revoke all on function public.manage_report_preset(text,uuid,text,jsonb) from public,anon;
grant execute on function public.manage_report_preset(text,uuid,text,jsonb) to authenticated;

-- Extend the existing guarded privacy workflows to the data introduced above.
alter function public.anonymize_customer(text,uuid) set schema private;
revoke all on function private.anonymize_customer(text,uuid) from public,anon,authenticated,service_role;
create function public.anonymize_customer(p_cpf text,p_request_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare v_result text;
begin
  v_result:=private.anonymize_customer(p_cpf,p_request_id);
  if v_result='ok' then
    update public.customer_request_events e set body=case when e.body is null then null else '[anonimizado]' end
    where e.request_id in(select id from public.customer_requests where cpf=p_cpf);
    delete from public.customer_activity_preferences where cpf=p_cpf;
  end if;
  return v_result;
end $$;
revoke all on function public.anonymize_customer(text,uuid) from public,anon;
grant execute on function public.anonymize_customer(text,uuid) to authenticated;

alter function public.customer_self_export(text) set schema private;
revoke all on function private.customer_self_export(text) from public,anon,authenticated,service_role;
create function public.customer_self_export(p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_original jsonb; v_cpf text:=private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  v_original:=private.customer_self_export(p_token);
  return v_original||jsonb_build_object('request_history',coalesce((select jsonb_agg(to_jsonb(t)) from(select e.id,e.request_id,e.actor_kind,e.event_type,e.body,e.created_at from public.customer_request_events e join public.customer_requests r on r.id=e.request_id where r.cpf=v_cpf order by e.created_at)t),'[]'::jsonb),'attachment_versions',coalesce((select jsonb_agg(to_jsonb(t)) from(select id,request_id,mime_type,file_size_bytes,created_at,superseded_by from public.customer_request_attachments where cpf=v_cpf)t),'[]'::jsonb),'activity_preferences',coalesce((select jsonb_agg(to_jsonb(t)-'cpf') from public.customer_activity_preferences t where cpf=v_cpf),'[]'::jsonb));
end $$;
revoke all on function public.customer_self_export(text) from public;
grant execute on function public.customer_self_export(text) to anon,authenticated;

alter function public.customer_data_export(text) set schema private;
revoke all on function private.customer_data_export(text) from public,anon,authenticated,service_role;
create function public.customer_data_export(p_cpf text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_original jsonb; v_cpf text:=regexp_replace(coalesce(p_cpf,''),'\D','','g');
begin
  v_original:=private.customer_data_export(v_cpf);
  return v_original||jsonb_build_object('request_history',coalesce((select jsonb_agg(to_jsonb(e)) from public.customer_request_events e join public.customer_requests r on r.id=e.request_id where r.cpf=v_cpf),'[]'::jsonb),'attachment_versions',coalesce((select jsonb_agg(to_jsonb(t)) from(select id,request_id,mime_type,file_size_bytes,created_at,superseded_by from public.customer_request_attachments where cpf=v_cpf)t),'[]'::jsonb),'activity_preferences',coalesce((select jsonb_agg(to_jsonb(t)-'cpf') from public.customer_activity_preferences t where cpf=v_cpf),'[]'::jsonb));
end $$;
revoke all on function public.customer_data_export(text) from public,anon;
grant execute on function public.customer_data_export(text) to authenticated;
