CREATE OR REPLACE FUNCTION public.touch_application_view(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  insert into public.application_viewers (application_id, user_id, seen_at) values (p_id, (select auth.uid()), now())
  on conflict (application_id, user_id) do update set seen_at = now();
  delete from public.application_viewers where seen_at < now() - interval '1 hour';
end$$;
