-- The "commission in the customer's price" pilot is switched per store by an operator administrator
-- (it was only reachable by a manual insert). Every change goes to the store's audit history.
create function public.store_commission_in_price_enabled(p_store_id uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return exists (select 1 from private.store_commission_price_eligibility e where e.store_id = p_store_id);
end;
$$;

create function public.set_store_commission_in_price(p_store_id uuid, p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_settings_confirmation();
  if p_enabled is null or not exists (select 1 from public.stores s where s.id = p_store_id) then
    raise exception 'invalid store' using errcode = '22023';
  end if;
  if p_enabled then
    insert into private.store_commission_price_eligibility (store_id) values (p_store_id) on conflict do nothing;
  else
    delete from private.store_commission_price_eligibility where store_id = p_store_id;
  end if;
  if found then
    insert into public.audit_events (store_id, actor_id, event_type, details)
    values (p_store_id, (select auth.uid()), 'store.commission_in_price', jsonb_build_object('enabled', p_enabled));
  end if;
end;
$$;

revoke all on function public.store_commission_in_price_enabled(uuid), public.set_store_commission_in_price(uuid, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.store_commission_in_price_enabled(uuid), public.set_store_commission_in_price(uuid, boolean)
  to authenticated;

notify pgrst, 'reload schema';
