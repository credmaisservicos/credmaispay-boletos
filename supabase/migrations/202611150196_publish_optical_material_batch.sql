-- Publish an optical campaign as one transaction and notify each target store once.
create function public.publish_optical_material_batch(p_materials jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_title text;
  v_kind text;
  v_path text;
  v_mime text;
  v_size_text text;
  v_size bigint;
  v_count integer := 0;
  v_store record;
begin
  if not coalesce((select private.is_operator()), false) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_materials is null or pg_catalog.jsonb_typeof(p_materials) <> 'array' then
    raise exception 'invalid material batch' using errcode = '22023';
  end if;
  if pg_catalog.jsonb_array_length(p_materials) not between 1 and 100 then
    raise exception 'invalid material batch' using errcode = '22023';
  end if;

  for v_item in select value from pg_catalog.jsonb_array_elements(p_materials) as items(value) loop
    if pg_catalog.jsonb_typeof(v_item) <> 'object' then
      raise exception 'invalid material entry' using errcode = '22023';
    end if;
    v_title := nullif(pg_catalog.btrim(v_item->>'title'), '');
    v_kind := v_item->>'kind';
    v_path := v_item->>'object_path';
    v_mime := v_item->>'mime_type';
    v_size_text := v_item->>'size';
    if v_title is null or pg_catalog.length(v_title) not between 3 and 120
      or v_kind is null or v_kind not in ('banner', 'cartaz', 'post', 'story', 'video', 'promocao', 'outro')
      or v_path is null or v_path !~ '^materiais/[0-9a-f-]{36}\.(png|jpg|webp)$'
      or v_mime is null or v_mime not in ('image/png', 'image/jpeg', 'image/webp')
      or v_size_text is null or v_size_text !~ '^[0-9]{1,8}$' then
      raise exception 'invalid optical material fields' using errcode = '22023';
    end if;
    if (v_mime = 'image/png' and v_path !~ '\.png$')
      or (v_mime = 'image/jpeg' and v_path !~ '\.jpg$')
      or (v_mime = 'image/webp' and v_path !~ '\.webp$') then
      raise exception 'image extension does not match mime type' using errcode = '22023';
    end if;
    v_size := v_size_text::bigint;
    if v_size not between 1 and 26214400 then
      raise exception 'invalid optical material size' using errcode = '22023';
    end if;
    if not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'marketing-materials' and o.name = v_path
    ) then
      raise exception 'file not uploaded' using errcode = '22023';
    end if;

    insert into public.marketing_materials (
      title, description, kind, object_path, mime_type, file_size_bytes,
      audience, segment, created_by
    ) values (
      v_title, 'Arte promocional para divulgação em óticas.', v_kind, v_path, v_mime, v_size,
      'segment', 'otica', (select auth.uid())
    );
    v_count := v_count + 1;
  end loop;

  for v_store in
    select s.id from public.stores s
    where s.active and private.announcement_targets_store('segment', 'otica', null, s.id)
  loop
    perform private.notify_store(
      v_store.id, 'material.new', '/loja/materiais', null,
      pg_catalog.jsonb_build_object('title', 'Novas artes de ótica')
    );
  end loop;
  return v_count;
end;
$$;

revoke all on function public.publish_optical_material_batch(jsonb) from public, anon;
grant execute on function public.publish_optical_material_batch(jsonb) to authenticated;
