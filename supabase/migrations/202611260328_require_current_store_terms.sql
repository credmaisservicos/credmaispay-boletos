create function private.store_terms_required(p_store uuid)
returns boolean language sql stable set search_path='' as $$
  select exists (
    select 1 from public.store_terms_pilot p join public.stores s on s.id=p.store_id and s.active
    cross join lateral private.current_store_terms_document(s.parent_store_id is not null) d
    where p.store_id=p_store and p.enabled and not exists (
      select 1 from public.store_terms_acceptances a where a.store_id=s.id and a.document_id=d.id
    )
  );
$$;
revoke all on function private.store_terms_required(uuid) from public,anon,authenticated,service_role;

create function public.store_terms_required()
returns boolean language sql stable security definer set search_path='' as $$
  select private.store_terms_required((select private.current_store_id()));
$$;
revoke all on function public.store_terms_required() from public,anon,authenticated,service_role;
grant execute on function public.store_terms_required() to authenticated;

create function private.require_terms_for_new_application()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='applications' then
    if new.status in ('draft','cancelled') or (tg_op='UPDATE' and old.status<>'draft') then return new; end if;
  end if;
  if private.store_terms_required(new.store_id) then
    raise exception 'store terms acceptance required' using errcode='55000';
  end if;
  return new;
end;
$$;
revoke all on function private.require_terms_for_new_application() from public,anon,authenticated,service_role;
create trigger require_terms_for_new_application before insert or update of status on public.applications
  for each row execute function private.require_terms_for_new_application();
create trigger require_terms_for_new_public_application before insert on public.pre_applications
  for each row execute function private.require_terms_for_new_application();
