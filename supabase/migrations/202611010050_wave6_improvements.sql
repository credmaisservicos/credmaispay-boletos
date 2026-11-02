-- Wave 6: marketing materials for one specific store, signature drawn at the store counter
-- (extra evidence next to the customer's acceptance in the app), similar customer records (operator).

-- ---------------------------------------------------------------------------------------------
-- Marketing material for one store.
alter table public.marketing_materials add column store_id uuid references public.stores(id);
alter table public.marketing_materials drop constraint marketing_materials_audience_check;
alter table public.marketing_materials add constraint marketing_materials_audience_check check (audience in ('all', 'segment', 'store'));
alter table public.marketing_materials add constraint marketing_materials_store check ((audience = 'store') = (store_id is not null));

drop policy marketing_materials_store_read on public.marketing_materials;
create policy marketing_materials_store_read on public.marketing_materials for select to authenticated using (
  active
  and (starts_on is null or starts_on <= (now() at time zone 'America/Sao_Paulo')::date)
  and (ends_on is null or ends_on >= (now() at time zone 'America/Sao_Paulo')::date)
  and private.announcement_targets_store(audience, segment, store_id, (select private.current_store_id()))
  and (select private.current_store_id()) is not null
);

drop function public.publish_marketing_material(text, text, text, text, text, bigint, text, text, date, date, text);
create or replace function public.publish_marketing_material(p_title text, p_description text, p_kind text, p_object_path text, p_mime text, p_size bigint,
  p_audience text, p_segment text, p_starts_on date, p_ends_on date, p_caption text, p_store_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_store record;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'marketing-materials' and o.name = p_object_path) then
    raise exception 'file not uploaded' using errcode = '22023';
  end if;
  if p_audience = 'store' and not exists (select 1 from public.stores s where s.id = p_store_id) then
    raise exception 'store not found' using errcode = '22023';
  end if;
  insert into public.marketing_materials (title, description, kind, object_path, mime_type, file_size_bytes, audience, segment, store_id, starts_on, ends_on, caption, created_by)
  values (trim(p_title), nullif(trim(coalesce(p_description, '')), ''), p_kind, p_object_path, p_mime, p_size, p_audience,
    case when p_audience = 'segment' then p_segment end, case when p_audience = 'store' then p_store_id end,
    p_starts_on, p_ends_on, nullif(trim(coalesce(p_caption, '')), ''), (select auth.uid()))
  returning id into v_id;
  if p_starts_on is null or p_starts_on <= (now() at time zone 'America/Sao_Paulo')::date then
    for v_store in select s.id from public.stores s where s.active and private.announcement_targets_store(p_audience, p_segment, p_store_id, s.id) loop
      perform private.notify_store(v_store.id, 'material.new', '/loja/materiais', null, jsonb_build_object('title', left(trim(p_title), 120)));
    end loop;
  end if;
  return v_id;
end; $$;
revoke all on function public.publish_marketing_material(text, text, text, text, text, bigint, text, text, date, date, text, uuid) from public, anon;
grant execute on function public.publish_marketing_material(text, text, text, text, text, bigint, text, text, date, date, text, uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Signature drawn by the customer at the store counter (PNG in a private bucket, one per sale, never edited).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('counter-signatures', 'counter-signatures', false, 307200, array['image/png'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy counter_signatures_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'counter-signatures' and (storage.foldername(name))[1] = (select private.current_store_id())::text);
create policy counter_signatures_read on storage.objects for select to authenticated
  using (bucket_id = 'counter-signatures' and ((select private.is_operator()) or (storage.foldername(name))[1] = (select private.current_store_id())::text));

create table public.sale_signatures (
  sale_id uuid primary key references public.sales(id),
  store_id uuid not null references public.stores(id),
  object_path text not null unique check (object_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.png$'),
  signer_name text not null check (length(trim(signer_name)) between 3 and 120),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  check (split_part(object_path, '/', 1) = store_id::text)
);
alter table public.sale_signatures enable row level security;
revoke all on public.sale_signatures from anon, authenticated;
grant select, insert on public.sale_signatures to authenticated;
create policy sale_signatures_read on public.sale_signatures for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));
create policy sale_signatures_insert on public.sale_signatures for insert to authenticated
  with check (store_id = (select private.current_store_id()) and created_by = (select auth.uid())
    and exists (select 1 from public.sales s where s.id = sale_id and s.store_id = (select private.current_store_id()) and s.status <> 'cancelled')
    and exists (select 1 from storage.objects o where o.bucket_id = 'counter-signatures' and o.name = object_path));

-- ---------------------------------------------------------------------------------------------
-- Operator: customer records that look like the same person under different CPFs
-- (same phone, or same name and birth date). Review only; nothing is merged automatically.
create or replace function public.operator_similar_customers()
returns table (reason text, match_key text, customers jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with base as (
    select c.id, c.cpf, c.full_name, c.birth_date, regexp_replace(c.phone, '\D', '', 'g') as phone_digits, s.name as store_name
    from public.customers c join public.stores s on s.id = c.store_id where s.slug not like 'loja-teste-qa-%'
  ), groups as (
    select 'telefone'::text as reason, b.phone_digits as match_key, b.* from base b
    where length(b.phone_digits) >= 10 and b.phone_digits in (select phone_digits from base group by phone_digits having count(distinct cpf) > 1)
    union all
    select 'nome', lower(b.full_name) || ' · ' || b.birth_date::text, b.* from base b
    where b.birth_date is not null and (lower(b.full_name), b.birth_date) in (select lower(full_name), birth_date from base where birth_date is not null group by 1, 2 having count(distinct cpf) > 1)
  )
  select g.reason, g.match_key, jsonb_agg(jsonb_build_object('id', g.id, 'cpf', g.cpf, 'full_name', g.full_name, 'store_name', g.store_name) order by g.cpf)
  from groups g group by g.reason, g.match_key order by g.reason, g.match_key limit 300;
end; $$;
revoke all on function public.operator_similar_customers() from public, anon;
grant execute on function public.operator_similar_customers() to authenticated;
