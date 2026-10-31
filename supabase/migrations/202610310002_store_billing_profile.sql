alter table public.stores
  add column legal_name text,
  add column cnpj text check (cnpj is null or cnpj ~ '^[0-9]{14}$'),
  add column phone text,
  add column email text,
  add column postal_code text,
  add column address_line text,
  add column address_number text,
  add column address_complement text,
  add column neighborhood text,
  add column city text,
  add column state text check (state is null or state ~ '^[A-Z]{2}$'),
  add column logo_path text;

create function public.update_store_billing_profile(
  p_legal_name text,
  p_cnpj text,
  p_phone text,
  p_email text,
  p_postal_code text,
  p_address_line text,
  p_address_number text,
  p_address_complement text,
  p_neighborhood text,
  p_city text,
  p_state text,
  p_logo_path text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id uuid;
  v_cnpj text;
begin
  if not (select private.is_store_admin()) then
    raise exception 'store administrator access required' using errcode = '42501';
  end if;

  v_store_id := (select private.current_store_id());
  if v_store_id is null then
    raise exception 'active store required' using errcode = '42501';
  end if;

  v_cnpj := nullif(regexp_replace(coalesce(p_cnpj, ''), '[^0-9]', '', 'g'), '');
  if v_cnpj is not null and length(v_cnpj) <> 14 then
    raise exception 'invalid cnpj' using errcode = '22023';
  end if;
  if p_state is not null and trim(p_state) <> '' and upper(trim(p_state)) !~ '^[A-Z]{2}$' then
    raise exception 'invalid state' using errcode = '22023';
  end if;
  if p_logo_path is not null and split_part(p_logo_path, '/', 1) <> v_store_id::text then
    raise exception 'invalid logo path' using errcode = '42501';
  end if;

  update public.stores
  set legal_name = nullif(trim(p_legal_name), ''),
      cnpj = v_cnpj,
      phone = nullif(trim(p_phone), ''),
      email = nullif(lower(trim(p_email)), ''),
      postal_code = nullif(regexp_replace(coalesce(p_postal_code, ''), '[^0-9]', '', 'g'), ''),
      address_line = nullif(trim(p_address_line), ''),
      address_number = nullif(trim(p_address_number), ''),
      address_complement = nullif(trim(p_address_complement), ''),
      neighborhood = nullif(trim(p_neighborhood), ''),
      city = nullif(trim(p_city), ''),
      state = nullif(upper(trim(p_state)), ''),
      logo_path = p_logo_path
  where id = v_store_id;

  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store_id, (select auth.uid()), 'store.billing_profile_updated', jsonb_build_object('updated', true));
end;
$$;

revoke all on function public.update_store_billing_profile(text, text, text, text, text, text, text, text, text, text, text, text) from public;
grant execute on function public.update_store_billing_profile(text, text, text, text, text, text, text, text, text, text, text, text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('store-logos', 'store-logos', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy store_logos_read on storage.objects for select to authenticated
  using (bucket_id = 'store-logos' and (private.is_operator() or (storage.foldername(name))[1] = (select private.current_store_id())::text));
create policy store_logos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'store-logos' and (storage.foldername(name))[1] = (select private.current_store_id())::text and (select private.is_store_admin()));
create policy store_logos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'store-logos' and (storage.foldername(name))[1] = (select private.current_store_id())::text and (select private.is_store_admin()));
