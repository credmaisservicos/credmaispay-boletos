CREATE OR REPLACE FUNCTION public.customer_interests_page(p_token text, p_page integer DEFAULT 1, p_query text DEFAULT ''::text, p_stage text DEFAULT ''::text, p_from date DEFAULT NULL::date, p_until date DEFAULT NULL::date) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text:=private.customer_session_cpf(p_token);v_result jsonb;
begin
 if v_cpf is null then return null; end if;
 with filtered as materialized (
 select i.id,i.store_id,s.name store_name,i.description,i.amount_cents,i.entry_cents,i.installment_count,i.payment_frequency,i.stage,i.created_at
 from public.customer_purchase_interests i join public.stores s on s.id=i.store_id
 where i.cpf=v_cpf and (coalesce(p_stage,'')='' or i.stage=p_stage)
 and (p_from is null or i.created_at>=p_from::timestamp at time zone 'America/Sao_Paulo')
 and (p_until is null or i.created_at<(p_until+1)::timestamp at time zone 'America/Sao_Paulo')
 and (coalesce(p_query,'')='' or i.description ilike '%'||left(p_query,80)||'%' or s.name ilike '%'||left(p_query,80)||'%')
 ), page as(select * from filtered order by created_at desc,id desc offset (greatest(1,least(coalesce(p_page,1),1000000))-1)*20 limit 20)
 select jsonb_build_object('total',(select count(*) from filtered),'items',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id desc) from page),'[]'::jsonb)) into v_result;
 return v_result;
end;$$;
