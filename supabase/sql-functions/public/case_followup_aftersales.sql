CREATE OR REPLACE FUNCTION public.case_followup_aftersales(p_token text DEFAULT NULL::text, p_page integer DEFAULT 1, p_sale_id uuid DEFAULT NULL::uuid, p_status text DEFAULT 'all'::text, p_event_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_operator boolean:=p_token is null and (select private.is_operator()); v_cpf text; v_result jsonb;
 v_offset bigint:=(greatest(1,least(coalesce(p_page,1),1000000))::bigint-1)*20;
begin
 if not coalesce(v_operator,false) then
  v_cpf:=private.customer_session_cpf(p_token);
  if v_cpf is null then return null;end if;
 end if;
 if p_status is null or p_status not in('all','requests','sent_to_lab','ready_for_pickup','picked_up','delivery_scheduled','delivered','exchange_requested','return_requested','in_review','resolved') then return null;end if;
 with rows as materialized (
 select e.id,e.sale_id,e.kind,e.scheduled_on,e.created_at,e.notes,a.id as application_id,a.protocol,a.sale_description as product,st.name as store,c.full_name as customer_name,
 coalesce(u.status,e.kind) as status,u.public_message,u.created_at as updated_at
 from public.store_aftersale_events e join public.sales s on s.id=e.sale_id and s.store_id=e.store_id
 join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id join public.stores st on st.id=e.store_id
 left join lateral(select f.status,f.public_message,f.created_at from public.case_followup_updates f where f.event_id=e.id order by f.created_at desc,f.id desc limit 1)u on true
 where (v_operator or c.cpf=v_cpf) and (p_sale_id is null or e.sale_id=p_sale_id) and (p_event_id is null or e.id=p_event_id)
 and (p_status='all' or (p_status='requests' and e.kind in('exchange_requested','return_requested') and coalesce(u.status,e.kind)<>'resolved') or coalesce(u.status,e.kind)=p_status)
 ), page as(select * from rows order by created_at desc,id desc limit 20 offset v_offset)
 select jsonb_build_object('count',(select count(*) from rows),'items',coalesce((select jsonb_agg(
 jsonb_build_object('id',p.id,'sale_id',p.sale_id,'kind',p.kind,'status',p.status,'scheduled_on',p.scheduled_on,'created_at',p.created_at,'public_message',p.public_message,'updated_at',p.updated_at,'protocol',p.protocol,'product',p.product,'store',p.store)
 ||case when v_operator then jsonb_build_object('notes',p.notes,'application_id',p.application_id,'customer_name',p.customer_name) else '{}'::jsonb end
 order by p.created_at desc,p.id desc) from page p),'[]'::jsonb)) into v_result;
 return v_result;
end $$;
