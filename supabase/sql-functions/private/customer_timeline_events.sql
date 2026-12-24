CREATE OR REPLACE FUNCTION private.customer_timeline_events(v_cpf text) RETURNS TABLE(id text, kind text, title text, message text, created_at timestamp with time zone, source_id uuid, request_id uuid, sale_id uuid, interest_id uuid, protocol text, store_name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
 with own_sales as materialized (
   select s.id,s.store_id,a.protocol,st.name as store_name
   from public.sales s join public.applications a on a.id=s.application_id and a.store_id=s.store_id
   join public.customers c on c.id=a.customer_id and c.store_id=a.store_id
   join public.stores st on st.id=s.store_id where c.cpf=v_cpf
 ), requests as materialized (
   select r.id,r.kind,r.message,r.created_at,s.id as sale_id,s.protocol,st.name as store_name,
     case when r.kind='renegociacao' then 'renegociacao' else 'atendimento' end as timeline_kind
   from public.customer_requests r left join own_sales s on s.id=r.sale_id
   left join public.stores st on st.id=r.store_id where r.cpf=v_cpf
 ), aftersales as materialized (
   select e.id,e.sale_id,e.kind,e.created_at,s.protocol,s.store_name
   from public.store_aftersale_events e join own_sales s on s.id=e.sale_id and s.store_id=e.store_id
 ), events as (
   select 'interest:'||i.id as id,'interesse'::text as kind,'Interesse de compra enviado'::text as title,
     i.description as message,i.created_at,i.id as source_id,null::uuid as request_id,
     null::uuid as sale_id,i.id as interest_id,null::text as protocol,st.name as store_name
   from public.customer_purchase_interests i join public.stores st on st.id=i.store_id where i.cpf=v_cpf
   union all
   select 'request:'||r.id,r.timeline_kind,case when r.kind='renegociacao' then 'Pedido de renegociação enviado' else 'Pedido de atendimento enviado' end,
     r.message,r.created_at,r.id,r.id,r.sale_id,null::uuid,r.protocol,r.store_name from requests r
   union all
   select 'request-event:'||e.id,r.timeline_kind,
     case e.event_type when 'answer' then 'Resposta ao atendimento' when 'message' then 'Mensagem enviada por você'
       when 'closed' then 'Atendimento encerrado' when 'cancelled' then 'Pedido cancelado' when 'reopened' then 'Atendimento reaberto' end,
     case when e.event_type='answer' or (e.event_type='message' and e.actor_kind='customer') then e.body else null end,
     e.created_at,r.id,r.id,r.sale_id,null::uuid,r.protocol,r.store_name
   from public.customer_request_events e join requests r on r.id=e.request_id
   -- Operator/system messages may hold internal reasons. Only explicit public answers and customer messages have bodies.
   where (e.event_type='answer' and e.actor_kind='operator') or (e.event_type='message' and e.actor_kind='customer')
     or e.event_type in('closed','cancelled','reopened')
   union all
   select 'decision:'||d.id,'renegociacao','Resposta à proposta de renegociação',d.public_message,d.created_at,r.id,r.id,r.sale_id,null::uuid,r.protocol,r.store_name
   from public.case_followup_decisions d join requests r on r.id=d.request_id
   union all
   select 'aftersale:'||e.id,'pos_venda',
     case e.kind when 'delivery_scheduled' then 'Entrega agendada' when 'delivered' then 'Entrega registrada'
       when 'exchange_requested' then 'Troca solicitada' when 'return_requested' then 'Devolução solicitada'
       when 'in_review' then 'Pós-venda em acompanhamento' when 'resolved' then 'Pós-venda concluído' end,
     null::text,e.created_at,e.id,null::uuid,e.sale_id,null::uuid,e.protocol,e.store_name from aftersales e
   union all
   select 'aftersale-update:'||u.id,'pos_venda',case u.status when 'resolved' then 'Pós-venda concluído' else 'Acompanhamento de pós-venda' end,
     u.public_message,u.created_at,e.id,null::uuid,e.sale_id,null::uuid,e.protocol,e.store_name
   from public.case_followup_updates u join aftersales e on e.id=u.event_id
   where nullif(trim(u.public_message),'') is not null
 ) select * from events;
$$;
