CREATE OR REPLACE FUNCTION public.customer_request_feedback(p_token text, p_id uuid, p_stars integer, p_reopen boolean, p_message text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text:=private.customer_session_cpf(p_token); r public.customer_requests;
begin
  if v_cpf is null then return 'invalid_session'; end if;
  select * into r from public.customer_requests where id=p_id and cpf=v_cpf for update;
  if not found then return 'not_found'; end if;
  if p_reopen then
    if r.status='open' or length(trim(coalesce(p_message,''))) not between 3 and 1000 then return 'invalid'; end if;
    insert into public.customer_request_events(request_id,actor_kind,event_type,body) values(r.id,'customer','message',trim(p_message));
    update public.customer_requests set status='open' where id=r.id;
  else
    if p_stars is null or p_stars not between 1 and 5 or r.status='open' then return 'invalid'; end if;
    update public.customer_requests set feedback=p_stars where id=r.id;
  end if;
  return 'ok';
end $$;
