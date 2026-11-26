create function public.update_store_contacts(p_phone text, p_email text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_phone text := nullif(trim(p_phone), '');
  v_email text := nullif(lower(trim(p_email)), '');
begin
  if v_store is null or not (select private.is_store_admin()) then
    raise exception 'store administrator access required' using errcode = '42501';
  end if;
  if length(v_phone) > 30 or length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'invalid store contact' using errcode = '22023';
  end if;

  update public.stores set phone = v_phone, email = v_email where id = v_store;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'store.billing_profile_updated', jsonb_build_object('updated', true));
end;
$$;
revoke all on function public.update_store_contacts(text, text) from public, anon;
grant execute on function public.update_store_contacts(text, text) to authenticated;

-- Existing deployed callers can still save contacts during the transition.
create or replace function public.update_store_billing_profile(
  p_legal_name text, p_cnpj text, p_phone text, p_email text, p_postal_code text, p_address_line text,
  p_address_number text, p_address_complement text, p_neighborhood text, p_city text, p_state text, p_logo_path text
)
returns void language sql security invoker set search_path = '' as $$
  select public.update_store_contacts(p_phone, p_email);
$$;

notify pgrst, 'reload schema';
