create view private.operator_function_overdue_sales as
select s.id,s.store_id,s.application_id,a.protocol,c.full_name as customer_name,st.name as store_name,
  min(i.due_on) as first_overdue_on,count(*) as overdue_count,sum(i.amount_cents)::bigint as overdue_cents
from public.sales s join public.applications a on a.id=s.application_id and a.store_id=s.store_id
join public.customers c on c.id=a.customer_id and c.store_id=s.store_id
join public.stores st on st.id=s.store_id
join public.installments i on i.sale_id=s.id and i.store_id=s.store_id and i.status not in ('paid','cancelled') and i.agreement_id is null
  and i.due_on<(now() at time zone 'America/Sao_Paulo')::date
where s.status='active' and c.full_name<>'Titular anonimizado'
  and not exists(select 1 from public.agreements g where g.sale_id=s.id and g.status='active')
group by s.id,a.protocol,c.full_name,st.name;
revoke all on private.operator_function_overdue_sales from public,anon,authenticated,service_role;

create function public.operator_function_collection(p_page integer default 1)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_count bigint; v_page integer;
begin
  if not private.operator_function_can('collection_read') then raise exception 'collection access required' using errcode='42501'; end if;
  select count(*) into v_count from private.operator_function_overdue_sales;
  v_page:=greatest(1,least(coalesce(p_page,1),greatest(1,ceil(v_count/25.0)::integer)));
  return jsonb_build_object('page',v_page,'count',v_count,'items',coalesce((select jsonb_agg(to_jsonb(s) order by s.first_overdue_on,s.id) from (
    select o.id,o.protocol,o.customer_name,o.store_name,o.first_overdue_on,o.overdue_count,o.overdue_cents,
      (select i.id from public.installments i where i.sale_id=o.id and i.store_id=o.store_id and i.status not in ('paid','cancelled')
        and i.agreement_id is null and i.due_on=o.first_overdue_on order by i.installment_number,i.id limit 1) as installment_id,
      (select max(c.created_at) from public.collection_contacts c where c.sale_id=o.id) as last_contact_at
    from private.operator_function_overdue_sales o order by o.first_overdue_on,o.id offset (v_page-1)::bigint*25 limit 25
  ) s),'[]'::jsonb));
end $$;

-- Existing contact validation and audit semantics. The scoped profile can only log activity for current overdue sales.
create or replace function public.record_collection_contact(p_sale_id uuid,p_installment_id uuid,p_channel text,p_outcome text,p_promised_on date,p_note text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_sale public.sales; v_id uuid; v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_scoped boolean:=private.operator_function_can('record_collection_contact');
begin
  if not ((select private.operator_can('finance')) or v_scoped) then raise exception 'operator access required' using errcode='42501'; end if;
  select * into v_sale from public.sales where id=p_sale_id;
  if not found then raise exception 'sale not found' using errcode='22023'; end if;
  if v_scoped and not exists(select 1 from private.operator_function_overdue_sales where id=p_sale_id) then
    raise exception 'sale outside collections queue' using errcode='42501'; end if;
  if p_installment_id is not null and not exists(select 1 from public.installments where id=p_installment_id and sale_id=p_sale_id
    and (not v_scoped or (status not in ('paid','cancelled') and agreement_id is null and due_on<v_today))) then
    raise exception 'installment not found' using errcode='22023'; end if;
  if p_outcome in ('promised','callback') then
    if p_promised_on is null or p_promised_on<v_today or p_promised_on>v_today+60 then raise exception 'invalid date' using errcode='22023'; end if;
  elsif p_promised_on is not null then raise exception 'date only for promises' using errcode='22023'; end if;
  insert into public.collection_contacts(store_id,sale_id,installment_id,channel,outcome,promised_on,note,created_by)
  values(v_sale.store_id,v_sale.id,p_installment_id,p_channel,p_outcome,p_promised_on,nullif(trim(coalesce(p_note,'')),''),(select auth.uid()))
  returning id into v_id;
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_sale.store_id,v_sale.application_id,(select auth.uid()),'collection.contact',
    jsonb_build_object('contact_id',v_id,'channel',p_channel,'outcome',p_outcome,'promised_on',p_promised_on));
  return v_id;
end $$;

create function private.operator_function_safe_support_text(p_text text)
returns text language sql immutable strict set search_path='' as $$
  select regexp_replace(p_text,'(^|[^0-9])[0-9]{3}\.?[0-9]{3}\.?[0-9]{3}-?[0-9]{2}(?=$|[^0-9])','\1***.***.***-**','g')
$$;
revoke all on function private.operator_function_safe_support_text(text) from public,anon,authenticated,service_role;

create view private.operator_function_support_tickets as
select t.id,t.store_id,t.subject,t.status,t.priority,t.last_message_at,t.paused_until,st.name as store_name
from public.support_tickets t join public.stores st on st.id=t.store_id
where t.category in ('acesso','cadastro','sistema','outro') and t.application_id is null and t.payout_id is null and t.fee_id is null;
revoke all on private.operator_function_support_tickets from public,anon,authenticated,service_role;

create function public.operator_function_support(p_page integer default 1,p_ticket_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_count bigint; v_page integer; v_ticket record;
begin
  if not private.operator_function_can('support_read') then raise exception 'support access required' using errcode='42501'; end if;
  if p_ticket_id is not null then
    select t.* into v_ticket from private.operator_function_support_tickets t where t.id=p_ticket_id;
    if not found then return null; end if;
    select count(*) into v_count from public.support_messages m where m.ticket_id=v_ticket.id and m.store_id=v_ticket.store_id;
    v_page:=greatest(1,least(coalesce(p_page,1),greatest(1,ceil(v_count/25.0)::integer)));
    return jsonb_build_object('page',v_page,'count',v_count,'ticket',jsonb_build_object('id',v_ticket.id,'status',v_ticket.status,
      'can_reply',v_ticket.status='open' and (v_ticket.paused_until is null or v_ticket.paused_until<=now()),
      'subject',private.operator_function_safe_support_text(v_ticket.subject),'store_name',v_ticket.store_name),
      'items',coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at desc,m.id desc) from (
        select x.id,x.from_operator,x.created_at,private.operator_function_safe_support_text(x.body) as body
        from public.support_messages x where x.ticket_id=v_ticket.id and x.store_id=v_ticket.store_id
        order by x.created_at desc,x.id desc offset (v_page-1)::bigint*25 limit 25
      ) m),'[]'::jsonb));
  end if;
  select count(*) into v_count from private.operator_function_support_tickets t where t.status='open';
  v_page:=greatest(1,least(coalesce(p_page,1),greatest(1,ceil(v_count/25.0)::integer)));
  return jsonb_build_object('page',v_page,'count',v_count,'items',coalesce((select jsonb_agg(to_jsonb(t) order by t.last_message_at,t.id) from (
    select t.id,private.operator_function_safe_support_text(t.subject) as subject,t.priority,t.store_name,t.last_message_at
    from private.operator_function_support_tickets t where t.status='open' order by t.last_message_at,t.id offset (v_page-1)::bigint*25 limit 25
  ) t),'[]'::jsonb));
end $$;

create function public.operator_function_reply_support(p_ticket_id uuid,p_body text)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_ticket public.support_tickets;
begin
  if not private.operator_function_can('reply_support_ticket') then raise exception 'support access required' using errcode='42501'; end if;
  if p_body is null or length(trim(p_body)) not between 1 and 4000 then raise exception 'invalid message' using errcode='22023'; end if;
  select * into v_ticket from public.support_tickets t where t.id=p_ticket_id for update;
  if not found or v_ticket.status<>'open' or v_ticket.paused_until>now() or not exists(select 1 from private.operator_function_support_tickets where id=v_ticket.id) then return false; end if;
  insert into public.support_messages(ticket_id,store_id,author_id,from_operator,body)
  values(v_ticket.id,v_ticket.store_id,(select auth.uid()),true,trim(p_body));
  update public.support_tickets set status='answered',last_message_at=now(),closed_at=null,requested_reply_at=null,paused_until=null where id=v_ticket.id;
  perform private.notify_store(v_ticket.store_id,'support.message','/loja/suporte/'||v_ticket.id,null,jsonb_build_object('subject',v_ticket.subject));
  return true;
end $$;

create function public.operator_function_audit(p_page integer default 1,p_application_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_count bigint; v_page integer;
begin
  if not private.operator_function_can('audit_read') then raise exception 'audit access required' using errcode='42501'; end if;
  if p_application_id is not null then
    select count(*) into v_count from public.application_documents d where d.application_id=p_application_id and d.active and d.document_type<>'prescription';
    v_page:=greatest(1,least(coalesce(p_page,1),greatest(1,ceil(v_count/25.0)::integer)));
    return jsonb_build_object('page',v_page,'count',v_count,'application',(
      select jsonb_build_object('id',a.id,'protocol',a.protocol,'name',c.full_name,'cpf',c.cpf)
      from public.applications a join public.customers c on c.id=a.customer_id and c.store_id=a.store_id where a.id=p_application_id
    ),'items',coalesce((select jsonb_agg(to_jsonb(d) order by d.created_at desc,d.id desc) from (
      select d.id,d.document_type,d.created_at,d.storage_removed_at is not null as removed
      from public.application_documents d where d.application_id=p_application_id and d.active and d.document_type<>'prescription'
      order by d.created_at desc,d.id desc offset (v_page-1)::bigint*25 limit 25
    ) d),'[]'::jsonb));
  end if;
  select count(*) into v_count from public.audit_events;
  v_page:=greatest(1,least(coalesce(p_page,1),greatest(1,ceil(v_count/25.0)::integer)));
  return jsonb_build_object('page',v_page,'count',v_count,'items',coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at desc,e.id desc) from (
    select e.id,e.event_type,e.created_at,e.application_id,s.name as store_name
    from public.audit_events e left join public.stores s on s.id=e.store_id
    order by e.created_at desc,e.id desc offset (v_page-1)::bigint*25 limit 25
  ) e),'[]'::jsonb));
end $$;

create function public.authorize_operator_function_audit_document(p_document_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare v_document public.application_documents;
begin
  if not private.operator_function_can('credit_document_read') then raise exception 'audit access required' using errcode='42501'; end if;
  select * into v_document from public.application_documents where id=p_document_id and active and document_type<>'prescription' and storage_removed_at is null;
  if not found then return null; end if;
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_document.store_id,v_document.application_id,(select auth.uid()),'document.accessed',
    jsonb_build_object('document_id',v_document.id,'document_type',v_document.document_type));
  return v_document.object_path;
end $$;

revoke all on function public.operator_function_collection(integer),public.operator_function_support(integer,uuid),
  public.operator_function_reply_support(uuid,text),public.operator_function_audit(integer,uuid),public.authorize_operator_function_audit_document(uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.operator_function_collection(integer),public.operator_function_support(integer,uuid),
  public.operator_function_reply_support(uuid,text),public.operator_function_audit(integer,uuid),public.authorize_operator_function_audit_document(uuid) to authenticated;

notify pgrst,'reload schema';
