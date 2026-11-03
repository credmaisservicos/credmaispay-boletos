-- The store admin sets the WhatsApp shown on the public form page ("Falar com a loja no WhatsApp").
create or replace function public.set_store_whatsapp(p_whatsapp text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_phone text := nullif(regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g'), '');
begin
  if v_store is null or not (select private.is_store_admin()) then raise exception 'store admin required' using errcode = '42501'; end if;
  if v_phone is not null and v_phone !~ '^[1-9][0-9]9?[0-9]{8}$' then raise exception 'invalid phone' using errcode = '22023'; end if;
  update public.stores set whatsapp = v_phone where id = v_store;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'store.whatsapp_changed', jsonb_build_object('set', v_phone is not null));
end; $$;
revoke all on function public.set_store_whatsapp(text) from public, anon;
grant execute on function public.set_store_whatsapp(text) to authenticated;
