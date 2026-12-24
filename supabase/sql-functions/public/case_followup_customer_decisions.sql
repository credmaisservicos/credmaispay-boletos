CREATE OR REPLACE FUNCTION public.case_followup_customer_decisions(p_token text, p_page integer DEFAULT 1) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text:=private.customer_session_cpf(p_token); v_offset bigint:=(greatest(1,least(coalesce(p_page,1),1000000))::bigint-1)*20;
begin
 if v_cpf is null then return null;end if;
 return jsonb_build_object('count',(select count(*) from public.customer_renegotiation_requests q join public.customer_requests r on r.id=q.request_id where r.cpf=v_cpf),
 'items',coalesce((select jsonb_agg(t order by t.created_at desc,t.request_id desc) from(
 select q.request_id,q.sale_id,q.created_at,q.total_cents,d.outcome,d.public_message,d.created_at as decided_at
 from public.customer_renegotiation_requests q join public.customer_requests r on r.id=q.request_id left join public.case_followup_decisions d on d.request_id=q.request_id
 where r.cpf=v_cpf order by q.created_at desc,q.request_id desc limit 20 offset v_offset)t),'[]'::jsonb));
end $$;
