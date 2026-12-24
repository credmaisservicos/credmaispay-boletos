CREATE OR REPLACE FUNCTION public.customer_timeline_read(p_token text, p_key text, p_event_at timestamp with time zone, p_read boolean) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text:=private.customer_session_cpf(p_token);v_event record;
begin
 if v_cpf is null then return 'invalid_session';end if;
 if p_key is null or length(p_key)>100 or p_read is null then return 'invalid';end if;
 select * into v_event from private.customer_timeline_events(v_cpf) where id=p_key;
 if not found then return 'not_found';end if;
 if p_event_at is null or p_event_at is distinct from v_event.created_at then return 'stale';end if;
 insert into public.customer_activity_preferences(cpf,event_key,event_at,read_at)
 values(v_cpf,'timeline:'||p_key,v_event.created_at,case when p_read then clock_timestamp() end)
 on conflict(cpf,event_key) do update set event_at=excluded.event_at,read_at=excluded.read_at;
 -- The latest public answer shares its read state with the existing notice center.
 if v_event.title='Resposta ao atendimento' and exists(select 1 from public.customer_requests r where r.id=v_event.request_id and r.cpf=v_cpf and r.responded_at=v_event.created_at) then
  insert into public.customer_activity_preferences(cpf,event_key,event_at,read_at)
  values(v_cpf,'r-'||v_event.request_id,v_event.created_at,case when p_read then clock_timestamp() end)
  on conflict(cpf,event_key) do update set event_at=excluded.event_at,read_at=excluded.read_at;
 end if;
 return 'ok';
end$$;
