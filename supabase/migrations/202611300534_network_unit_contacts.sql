-- The head office administration keeps the contacts of every branch from one screen (Minhas unidades → Dados das
-- filiais): phone, e-mail and the WhatsApp shown on the public form. The same rules as each unit's own profile apply;
-- the reach is private.network_units() (authorized network, MFA) and each change is audited on the branch.
-- The registered name, document and address stay with the CredMaisPay registration review.
create function public.network_unit_contacts()
returns table (store_id uuid, name text, neighborhood text, city text, state text, is_head_office boolean,
  phone text, email text, whatsapp text, address text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.name, s.neighborhood, s.city, s.state, s.parent_store_id is null, s.phone, s.email, s.whatsapp,
    nullif(concat_ws(', ', nullif(concat_ws(' ', s.address_line, s.address_number), ''), s.neighborhood,
      nullif(concat_ws('/', s.city, s.state), '')), '')
  from public.stores s join private.network_units() u on u.store_id = s.id
  order by s.parent_store_id is not null, s.name, s.id
$$;
revoke all on function public.network_unit_contacts() from public, anon;
grant execute on function public.network_unit_contacts() to authenticated;

create function public.update_network_unit_contacts(p_store_id uuid, p_phone text, p_email text, p_whatsapp text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_phone text := nullif(trim(p_phone), '');
  v_email text := nullif(lower(trim(p_email)), '');
  v_whatsapp text := nullif(regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g'), '');
begin
  if p_store_id is null or not exists (select 1 from private.network_units() u where u.store_id = p_store_id) then
    raise exception 'network administration required' using errcode = '42501';
  end if;
  if length(v_phone) > 30 or length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    or (v_whatsapp is not null and v_whatsapp !~ '^[1-9][0-9]9?[0-9]{8}$') then
    raise exception 'invalid store contact' using errcode = '22023';
  end if;
  update public.stores set phone = v_phone, email = v_email, whatsapp = v_whatsapp where id = p_store_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), 'store.contacts_updated_by_network',
    jsonb_build_object('phone', v_phone is not null, 'email', v_email is not null, 'whatsapp', v_whatsapp is not null));
end;
$$;
revoke all on function public.update_network_unit_contacts(uuid, text, text, text) from public, anon;
grant execute on function public.update_network_unit_contacts(uuid, text, text, text) to authenticated;
notify pgrst, 'reload schema';
