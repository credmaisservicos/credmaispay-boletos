CREATE OR REPLACE FUNCTION private.store_quotations_data(p_page integer DEFAULT 1, p_query text DEFAULT ''::text, p_stage text DEFAULT ''::text, p_from date DEFAULT NULL::date, p_until date DEFAULT NULL::date, p_page_size integer DEFAULT 20) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=private.store_module_access('agenda_ler');v_result jsonb;
begin
 with filtered as materialized (
 select q.*,c.full_name customer_name,coalesce(i.stage='cancelled',false) cancelled_interest
 from public.store_quotations q join public.customers c on c.id=q.customer_id and c.store_id=q.store_id
 left join public.customer_purchase_interests i on i.id=q.interest_id
 where q.store_id=v_store and (private.store_sees_all() or q.created_by=(select auth.uid()))
 and (coalesce(p_stage,'')='' or q.stage=p_stage)
 and (p_from is null or q.created_at>=p_from::timestamp at time zone 'America/Sao_Paulo')
 and (p_until is null or q.created_at<(p_until+1)::timestamp at time zone 'America/Sao_Paulo')
 and (coalesce(p_query,'')='' or q.description ilike '%'||left(p_query,80)||'%' or c.full_name ilike '%'||left(p_query,80)||'%')
 ), page as(select * from filtered order by created_at desc,id desc offset (greatest(1,least(coalesce(p_page,1),1000000))-1)*p_page_size limit p_page_size)
 select jsonb_build_object('total',(select count(*) from filtered),'items',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id desc) from page),'[]'::jsonb)) into v_result;
 return v_result;
end;$$;
