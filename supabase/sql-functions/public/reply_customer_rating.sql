CREATE OR REPLACE FUNCTION public.reply_customer_rating(p_id uuid, p_reply text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reply, ''))) not between 2 and 1000 then raise exception 'invalid reply' using errcode = '22023'; end if;
  update public.customer_ratings set reply = trim(p_reply), replied_by = (select auth.uid()), replied_at = now() where id = p_id;
  if not found then raise exception 'rating not found' using errcode = 'P0002'; end if;
end$$;
