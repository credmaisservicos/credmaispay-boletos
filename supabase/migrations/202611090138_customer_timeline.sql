-- Public customer history uses genuine dated records, never current-status snapshots or internal notes.
create index customer_requests_cpf_timeline_idx on public.customer_requests(cpf,created_at desc,id desc);

create function public.customer_timeline_page(p_token text,p_page integer default 1,p_kind text default '')
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare v_cpf text; v_result jsonb;
 v_offset bigint:=(greatest(1,least(coalesce(p_page,1),1000000))::bigint-1)*25;
begin
 if p_kind is null or p_kind not in('','interesse','atendimento','renegociacao','pos_venda') then return null;end if;
 -- This native authorization refreshes last_seen_at, so PostgREST must execute this RPC read-write.
 v_cpf:=private.customer_session_cpf(p_token);
 if v_cpf is null then return null;end if;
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
 ), filtered as materialized (select * from events where p_kind='' or kind=p_kind),
 page as (select * from filtered order by created_at desc,id desc limit 25 offset v_offset)
 select jsonb_build_object('count',(select count(*) from filtered),
   'items',coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc,p.id desc) from page p),'[]'::jsonb)) into v_result;
 return v_result;
end $$;
revoke all on function public.customer_timeline_page(text,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.customer_timeline_page(text,integer,text) to anon,authenticated;
