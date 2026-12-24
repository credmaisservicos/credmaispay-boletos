CREATE OR REPLACE FUNCTION public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_user uuid := (select auth.uid());
  v_store uuid := (select private.current_store_id());
  v_area text;
begin
  if v_user is null then raise exception 'session required' using errcode = '42501'; end if;
  if (select private.is_operator()) then v_area := 'operator'; v_store := null;
  elsif v_store is not null then v_area := 'store';
  else raise exception 'active membership required' using errcode = '42501'; end if;
  insert into public.push_subscriptions (endpoint, p256dh, auth, user_id, customer_cpf, area, store_id)
  values (p_endpoint, p_p256dh, p_auth, v_user, null, v_area, v_store)
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, user_id = excluded.user_id,
    customer_cpf = null, area = excluded.area, store_id = excluded.store_id, failures = 0;
end; $$;
