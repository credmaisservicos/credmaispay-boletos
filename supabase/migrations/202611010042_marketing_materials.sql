-- Marketing materials (banners, posters, social posts, promotions) published by CredMaisPay for the
-- stores to download and use to advertise the crediário. Files are public by nature (advertising);
-- only operators upload or remove them. Stores see the active ones for their segment.

alter table public.user_notifications drop constraint user_notifications_event_type_check;
alter table public.user_notifications add constraint user_notifications_event_type_check check (event_type = any (array[
  'application.submitted', 'application.approved', 'application.rejected', 'application.needs_information',
  'payout.created', 'payout.failed', 'payment.review', 'agreement.created', 'fee.created', 'sale.cancelled',
  'support.message', 'store.payout_changed', 'document.flagged', 'collection.promise_broken', 'upload.received',
  'sale.completed', 'contract.accepted', 'customer.request',
  'pre_application.received', 'application.message', 'sale.cancellation_requested', 'sale.cancellation_decided',
  'announcement.new', 'task.due', 'material.new'
]));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('marketing-materials', 'marketing-materials', true, 26214400, array['image/png', 'image/jpeg', 'image/webp', 'application/pdf', 'video/mp4'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy marketing_materials_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'marketing-materials' and (select private.is_operator()));
create policy marketing_materials_delete on storage.objects for delete to authenticated
  using (bucket_id = 'marketing-materials' and (select private.is_operator()));
create policy marketing_materials_read on storage.objects for select to authenticated
  using (bucket_id = 'marketing-materials');

create table public.marketing_materials (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 3 and 120),
  description text check (description is null or length(description) <= 1000),
  kind text not null check (kind in ('banner', 'cartaz', 'post', 'story', 'video', 'promocao', 'outro')),
  object_path text not null unique check (object_path ~ '^materiais/[0-9a-f-]{36}\.(png|jpg|webp|pdf|mp4)$'),
  mime_type text not null check (mime_type in ('image/png', 'image/jpeg', 'image/webp', 'application/pdf', 'video/mp4')),
  file_size_bytes bigint not null check (file_size_bytes between 1 and 26214400),
  audience text not null default 'all' check (audience in ('all', 'segment')),
  segment text,
  starts_on date,
  ends_on date,
  caption text check (caption is null or length(caption) <= 2000),
  active boolean not null default true,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint marketing_materials_segment check ((audience = 'segment') = (segment is not null)),
  constraint marketing_materials_dates check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create index marketing_materials_active_idx on public.marketing_materials (active, created_at desc);
alter table public.marketing_materials enable row level security;
revoke all on public.marketing_materials from anon, authenticated;
grant select, update on public.marketing_materials to authenticated;
create policy marketing_materials_operator_read on public.marketing_materials for select to authenticated
  using ((select private.is_operator()));
create policy marketing_materials_store_read on public.marketing_materials for select to authenticated using (
  active
  and (starts_on is null or starts_on <= (now() at time zone 'America/Sao_Paulo')::date)
  and (ends_on is null or ends_on >= (now() at time zone 'America/Sao_Paulo')::date)
  and private.announcement_targets_store(audience, segment, null, (select private.current_store_id()))
  and (select private.current_store_id()) is not null
);
create policy marketing_materials_operator_update on public.marketing_materials for update to authenticated
  using ((select private.is_operator())) with check ((select private.is_operator()));

-- Registers an uploaded file (operator) and tells the target stores.
create or replace function public.publish_marketing_material(p_title text, p_description text, p_kind text, p_object_path text, p_mime text, p_size bigint,
  p_audience text, p_segment text, p_starts_on date, p_ends_on date, p_caption text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_store record;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'marketing-materials' and o.name = p_object_path) then
    raise exception 'file not uploaded' using errcode = '22023';
  end if;
  insert into public.marketing_materials (title, description, kind, object_path, mime_type, file_size_bytes, audience, segment, starts_on, ends_on, caption, created_by)
  values (trim(p_title), nullif(trim(coalesce(p_description, '')), ''), p_kind, p_object_path, p_mime, p_size, p_audience,
    case when p_audience = 'segment' then p_segment end, p_starts_on, p_ends_on, nullif(trim(coalesce(p_caption, '')), ''), (select auth.uid()))
  returning id into v_id;
  if p_starts_on is null or p_starts_on <= (now() at time zone 'America/Sao_Paulo')::date then
    for v_store in select s.id from public.stores s where s.active and private.announcement_targets_store(p_audience, p_segment, null, s.id) loop
      perform private.notify_store(v_store.id, 'material.new', '/loja/materiais', null, jsonb_build_object('title', left(trim(p_title), 120)));
    end loop;
  end if;
  return v_id;
end; $$;
revoke all on function public.publish_marketing_material(text, text, text, text, text, bigint, text, text, date, date, text) from public, anon;
grant execute on function public.publish_marketing_material(text, text, text, text, text, bigint, text, text, date, date, text) to authenticated;
