CREATE OR REPLACE FUNCTION public.customer_timeline_page(p_token text, p_page integer DEFAULT 1, p_kind text DEFAULT ''::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text:=private.customer_session_cpf(p_token);v_result jsonb;
begin
 if v_cpf is null or p_kind is null or p_kind not in('','interesse','atendimento','renegociacao','pos_venda') then return null;end if;
 with filtered as materialized(select * from private.customer_timeline_events(v_cpf) where p_kind='' or kind=p_kind),
 page as(select * from filtered order by created_at desc,id desc limit 25 offset ((greatest(1,least(coalesce(p_page,1),1000000))::bigint-1)*25))
 select jsonb_build_object('count',(select count(*) from filtered),'items',coalesce((select jsonb_agg(to_jsonb(p) order by created_at desc,id desc) from page p),'[]'::jsonb)) into v_result;
 return v_result;
end$$;
