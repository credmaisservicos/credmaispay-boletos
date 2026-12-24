CREATE OR REPLACE FUNCTION public.case_followup_history(p_event_id uuid, p_page integer DEFAULT 1, p_token text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_operator boolean:=p_token is null and (select private.is_operator()); v_cpf text; v_offset bigint:=(greatest(1,least(coalesce(p_page,1),1000000))::bigint-1)*20;
begin
 if not coalesce(v_operator,false) then v_cpf:=private.customer_session_cpf(p_token);if v_cpf is null then return null;end if;end if;
 if not exists(select 1 from public.store_aftersale_events e join public.sales s on s.id=e.sale_id join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id where e.id=p_event_id and (v_operator or c.cpf=v_cpf)) then return null;end if;
 return jsonb_build_object('count',(select count(*) from public.case_followup_updates where event_id=p_event_id),'items',coalesce((select jsonb_agg(
 jsonb_build_object('id',t.id,'status',t.status,'public_message',t.public_message,'created_at',t.created_at)||case when v_operator then jsonb_build_object('notes',t.notes) else '{}'::jsonb end order by t.created_at desc,t.id desc)
 from(select * from public.case_followup_updates where event_id=p_event_id order by created_at desc,id desc limit 20 offset v_offset)t),'[]'::jsonb));
end $$;
