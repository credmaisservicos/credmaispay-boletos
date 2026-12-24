CREATE OR REPLACE FUNCTION private.store_interests_data(p_page integer DEFAULT 1, p_query text DEFAULT ''::text, p_stage text DEFAULT ''::text, p_from date DEFAULT NULL::date, p_until date DEFAULT NULL::date, p_id uuid DEFAULT NULL::uuid, p_page_size integer DEFAULT 20) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=private.store_module_access('agenda_ler'); v_result jsonb;
begin
 with filtered as materialized (
 select i.id,i.store_id,i.contact_name,i.contact_phone,i.contact_shared_at,i.description,i.amount_cents,i.entry_cents,i.installment_count,i.payment_frequency,i.stage,i.created_at,
 c.id customer_id,coalesce(c.full_name,'Cliente ainda sem cadastro nesta loja') customer_name
 from public.customer_purchase_interests i
 left join lateral (select c.id,c.full_name from public.customers c where c.store_id=v_store and c.cpf=i.cpf and c.archived_at is null and (private.store_sees_all() or private.crm_can_customer(c.id)) order by c.id limit 1)c on true
 where i.store_id=v_store and (private.store_sees_all() or c.id is not null)
 and (p_id is null or i.id=p_id) and (coalesce(p_stage,'')='' or i.stage=p_stage)
 and (p_from is null or i.created_at >= p_from::timestamp at time zone 'America/Sao_Paulo')
 and (p_until is null or i.created_at < (p_until+1)::timestamp at time zone 'America/Sao_Paulo')
 and (coalesce(p_query,'')='' or i.description ilike '%'||left(p_query,80)||'%' or i.contact_name ilike '%'||left(p_query,80)||'%')
 ), page as(select * from filtered order by created_at desc,id desc offset (greatest(1,least(coalesce(p_page,1),1000000))-1)*p_page_size limit p_page_size)
 select jsonb_build_object('total',(select count(*) from filtered),'items',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id desc) from page),'[]'::jsonb)) into v_result;
 return v_result;
end;$$;
