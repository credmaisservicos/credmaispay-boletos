CREATE OR REPLACE FUNCTION public.customer_manage_request(p_token text, p_id uuid, p_action text, p_message text DEFAULT NULL::text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text:=private.customer_session_cpf(p_token); r public.customer_requests;
begin
  if v_cpf is null then return 'invalid_session'; end if;
  select * into r from public.customer_requests where id=p_id and cpf=v_cpf for update;
  if not found then return 'not_found'; end if;
  if p_action='cancel' then
    if r.status<>'open' or r.responded_at is not null then return 'invalid_state'; end if;
    update public.customer_requests set status='cancelled' where id=r.id;
  elsif p_action='comment' then
    if r.status not in('open','answered') or length(trim(coalesce(p_message,''))) not between 3 and 2000 then return 'invalid'; end if;
    if (select count(*) from public.customer_request_events where request_id=r.id and actor_kind='customer' and created_at>now()-interval '1 day')>=20 then return 'too_many'; end if;
    insert into public.customer_request_events(request_id,actor_kind,event_type,body) values(r.id,'customer','message',trim(p_message));
    update public.customer_requests set status='open' where id=r.id;
  else return 'invalid'; end if;
  return 'ok';
end $$;
