update public.platform_settings set bureau_reuse_days = 90 where singleton and bureau_reuse_days > 90;
alter table public.platform_settings drop constraint platform_settings_bureau_reuse_days_check;
alter table public.platform_settings add constraint platform_settings_bureau_reuse_days_check check (bureau_reuse_days between 0 and 90);

create or replace function private.bureau_reuse_source(p_document text, p_items text[], p_days integer)
returns public.bureau_consultations language sql stable security definer set search_path = '' as $$
  select c.* from public.bureau_consultations c
  where p_days > 0 and c.document = p_document and c.status = 'concluido' and c.results is not null
    and jsonb_typeof(c.results) = 'array' and c.reused_from is null
    and c.finished_at > now() - make_interval(days => least(p_days, 90))
    and c.items @> p_items
    and not exists (
      select 1 from unnest(p_items) as wanted(code)
      where not exists (
        select 1 from jsonb_array_elements(c.results) r
        where r ->> 'item' = wanted.code and (r -> 'erro' is null or jsonb_typeof(r -> 'erro') = 'null' or r ->> 'erro' = '')))
  order by c.finished_at desc limit 1;
$$;

create or replace function public.set_bureau_reuse_days(p_days integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('settings')) then raise exception 'admin required' using errcode = '42501'; end if;
  if p_days is null or p_days not between 0 and 90 then raise exception 'invalid days' using errcode = '22023'; end if;
  update public.platform_settings set bureau_reuse_days = p_days where singleton;
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'settings.changed', jsonb_build_object('area', 'bureau_reuse_days', 'days', p_days));
end; $$;

create or replace function public.set_bureau_settings_full(
  p_markup_bps integer, p_store_enabled boolean, p_default_items text[], p_reuse_days integer
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  perform public.set_bureau_reuse_days(p_reuse_days);
  perform public.set_bureau_settings(p_markup_bps, p_store_enabled, p_default_items);
end; $$;
