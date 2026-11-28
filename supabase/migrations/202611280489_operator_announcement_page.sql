create function public.operator_announcement_page(p_page integer default 1)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  v_result jsonb;
begin
  if not (select private.is_operator()) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_page is null or p_page not between 1 and 100000 then
    raise exception 'invalid announcement page' using errcode = '22023';
  end if;

  with reads as materialized (
    select r.announcement_id,count(distinct r.store_id) as read_count
    from public.store_announcement_reads r group by r.announcement_id
  ), stats as (
    select count(*) as count,
      count(*) filter(where a.cancelled_at is null and a.visible_from>statement_timestamp()) as scheduled,
      count(*) filter(where a.cancelled_at is not null) as cancelled,
      coalesce(sum(r.read_count),0) as read_total
    from public.store_announcements a left join reads r on r.announcement_id=a.id
  ), bounds as (
    select stats.*,least(p_page,greatest(1,ceil(count/50.0)))::integer as page from stats
  ), visible as (
    select a.id,a.title,a.body,a.audience,a.segment,a.store_id,a.created_at,a.visible_from,a.notified_at,a.cancelled_at
    from public.store_announcements a
    order by a.created_at desc,a.id desc
    offset (select (b.page-1)*50 from bounds b) limit 50
  ), active_stores as materialized (
    select s.id,s.name,s.segment from public.stores s where s.active and s.slug not like 'loja-teste-qa-%'
  ), by_segment as (
    select s.segment,count(*) as count from active_stores s where s.segment is not null group by s.segment
  )
  select to_jsonb(b) || jsonb_build_object(
    'segments',coalesce((select jsonb_agg(s.segment order by s.segment) from by_segment s),'[]'::jsonb),
    'rows',coalesce((
      select jsonb_agg(to_jsonb(a) || jsonb_build_object(
        'read_count',coalesce(r.read_count,0),'target_name',s.name,
        'target_count',case a.audience when 'store' then 1 when 'segment' then coalesce(ns.count,0)
          else (select count(*) from active_stores) end
      ) order by a.created_at desc,a.id desc)
      from visible a left join reads r on r.announcement_id=a.id
      left join active_stores s on s.id=a.store_id
      left join by_segment ns on ns.segment=a.segment
    ),'[]'::jsonb)
  ) into v_result from bounds b;
  return v_result;
end;
$$;
revoke all on function public.operator_announcement_page(integer) from public,anon,authenticated,service_role;
grant execute on function public.operator_announcement_page(integer) to authenticated;
create or replace function public.update_store_announcement(p_id uuid, p_title text, p_body text, p_visible_from timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.store_announcements;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_title, ''))) not between 3 and 120 or length(trim(coalesce(p_body, ''))) not between 3 and 4000 then
    raise exception 'invalid announcement' using errcode = '22023';
  end if;
  select * into v_row from public.store_announcements where id = p_id for update;
  if not found then raise exception 'announcement not found' using errcode = 'P0002'; end if;
  if v_row.cancelled_at is not null then raise exception 'announcement cancelled' using errcode = '22023'; end if;
  if p_visible_from is not null and (v_row.notified_at is not null or p_visible_from <= now()) then
    raise exception 'only a scheduled announcement can be rescheduled to the future' using errcode = '22023';
  end if;
  update public.store_announcements
  set title = trim(p_title), body = trim(p_body), visible_from = coalesce(p_visible_from, visible_from)
  where id = p_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_row.store_id, (select auth.uid()), 'announcement.updated', jsonb_build_object('announcement_id', p_id,
    'before', jsonb_build_object('title', v_row.title, 'visible_from', v_row.visible_from)));
end $$;

create or replace function public.cancel_store_announcement(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.store_announcements;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_row from public.store_announcements where id = p_id for update;
  if not found then raise exception 'announcement not found' using errcode = 'P0002'; end if;
  if v_row.cancelled_at is not null then raise exception 'announcement already cancelled' using errcode = '22023'; end if;
  update public.store_announcements
  set cancelled_at = now(), cancelled_by = (select auth.uid()), notified_at = coalesce(notified_at, now())
  where id = p_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_row.store_id, (select auth.uid()), 'announcement.cancelled', jsonb_build_object('announcement_id', p_id, 'title', v_row.title,
    'was_scheduled', v_row.notified_at is null, 'reason', trim(p_reason)));
end $$;

create or replace function public.edit_store_announcement(p_id uuid, p_title text, p_body text, p_visible_from timestamptz, p_audience text, p_segment text, p_store_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.store_announcements;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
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

create or replace function public.duplicate_admin_announcement(p_id uuid, p_customer boolean, p_visible_from timestamptz) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_customer public.customer_announcements; v_store public.store_announcements; v_id uuid;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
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

notify pgrst,'reload schema';
