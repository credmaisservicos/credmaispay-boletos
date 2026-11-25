-- Enforce store capabilities at the data boundary, even when staff visibility is broad.
drop policy applications_read on public.applications;
create policy applications_read on public.applications for select to authenticated using (
  (select private.is_operator())
  or (store_id = (select private.current_store_id())
    and (select private.store_can('vender'))
    and ((select private.store_sees_all()) or created_by = (select auth.uid())))
);

drop policy application_documents_read on public.application_documents;
create policy application_documents_read on public.application_documents for select to authenticated using (
  (select private.is_operator())
  or (store_id = (select private.current_store_id())
    and (select private.store_can('vender'))
    and ((select private.store_sees_all())
      or exists (select 1 from public.applications a where a.id = application_documents.application_id and a.created_by = (select auth.uid()))))
);

-- Store announcements and their optional e-mails are administrative broadcasts.
create or replace function public.create_announcement(p_title text, p_body text, p_audience text, p_segment text, p_store_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_store record;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.operator_can('admin')) then
    raise exception 'admin access required to publish store announcements' using errcode = '42501';
  end if;
  insert into public.store_announcements (title, body, audience, segment, store_id, created_by)
  values (trim(p_title), trim(p_body), p_audience, case when p_audience = 'segment' then p_segment end, case when p_audience = 'store' then p_store_id end, (select auth.uid()))
  returning id into v_id;
  for v_store in select s.id from public.stores s where s.active and private.announcement_targets_store(p_audience, p_segment, p_store_id, s.id) loop
    perform private.notify_store(v_store.id, 'announcement.new', '/loja/comunicados', null, jsonb_build_object('title', left(trim(p_title), 120)));
  end loop;
  return v_id;
end; $$;

create or replace function public.create_scheduled_announcement(p_title text, p_body text, p_audience text, p_segment text, p_store_id uuid, p_visible_from timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.operator_can('admin')) then
    raise exception 'admin access required to publish store announcements' using errcode = '42501';
  end if;
  if p_visible_from is null or p_visible_from <= now() then return public.create_announcement(p_title, p_body, p_audience, p_segment, p_store_id); end if;
  insert into public.store_announcements (title, body, audience, segment, store_id, created_by, visible_from, notified_at)
  values (trim(p_title), trim(p_body), p_audience, case when p_audience = 'segment' then p_segment end, case when p_audience = 'store' then p_store_id end, (select auth.uid()), p_visible_from, null)
  returning id into v_id;
  return v_id;
end; $$;
