CREATE OR REPLACE FUNCTION public.customer_activity_preferences(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text:=private.customer_session_cpf(p_token);
begin
 if v_cpf is null then return null;end if;
 return coalesce((select jsonb_agg(to_jsonb(t)) from (
  select event_key,event_at,read_at,archived_at from public.customer_activity_preferences
  where cpf=v_cpf and event_key not like 'timeline:%' order by event_at desc limit 2000
 )t),'[]'::jsonb);
end$$;
