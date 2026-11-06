-- Read-only pagination respects the caller's existing RLS and role.
create function public.support_inbox_page(p_filter text default 'abertos',p_query text default '',p_store_id uuid default null,p_page integer default 1,p_page_size integer default 50)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
  if not exists(select 1 from public.user_memberships m where m.user_id=(select auth.uid()) and m.active and m.role in('operator','store_admin','store_staff')) then raise exception 'access denied' using errcode='42501'; end if;
  if p_filter is null or p_filter not in('abertos','encerrados','todos') or p_page is null or p_page<1 or p_page>1000000 or p_page_size is null or p_page_size not between 1 and 100 or length(coalesce(p_query,''))>100 then raise exception 'invalid filters' using errcode='22023'; end if;
  return(with filtered as materialized(
    select t.id,t.store_id,t.application_id,t.subject,t.status,t.opened_by_operator,t.created_at,t.last_message_at,t.closed_at
    from public.support_tickets t left join public.stores s on s.id=t.store_id left join public.applications a on a.id=t.application_id
    where (p_store_id is null or t.store_id=p_store_id)
      and (p_filter='todos' or (p_filter='abertos' and t.status<>'closed') or (p_filter='encerrados' and t.status='closed'))
      and (trim(coalesce(p_query,''))='' or position(lower(trim(p_query)) in lower(concat_ws(' ',t.subject,s.name,a.protocol)))>0)
  )select jsonb_build_object('count',(select count(*) from filtered),'items',coalesce((select jsonb_agg(to_jsonb(r)||jsonb_build_object('first_reply_at',(select min(m.created_at) from public.support_messages m where m.ticket_id=r.id and m.from_operator))) from(select * from filtered order by last_message_at desc,id desc limit p_page_size offset (p_page-1)*p_page_size)r),'[]'::jsonb)));
end $$;
revoke all on function public.support_inbox_page(text,text,uuid,integer,integer) from public,anon;
grant execute on function public.support_inbox_page(text,text,uuid,integer,integer) to authenticated;

create function public.customer_request_inbox_page(p_filter text default 'abertos',p_query text default '',p_store_id uuid default null,p_page integer default 1,p_page_size integer default 50)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
  if not exists(select 1 from public.user_memberships m where m.user_id=(select auth.uid()) and m.active and m.role='operator') then raise exception 'operator access required' using errcode='42501'; end if;
  if p_filter is null or p_filter not in('abertos','respondidos','encerrados','todos','nao-reconhece') or p_page is null or p_page<1 or p_page>1000000 or p_page_size is null or p_page_size not between 1 and 100 or length(coalesce(p_query,''))>100 then raise exception 'invalid filters' using errcode='22023'; end if;
  return(with filtered as materialized(
    select r.id,r.cpf,r.customer_name,r.store_id,r.sale_id,r.kind,r.message,r.status,r.response,r.created_at,r.responded_at
    from public.customer_requests r left join public.stores s on s.id=r.store_id left join public.sales v on v.id=r.sale_id left join public.applications a on a.id=v.application_id
    where (p_store_id is null or r.store_id=p_store_id)
      and (p_filter='todos' or (p_filter='abertos' and r.status='open') or (p_filter='respondidos' and r.status='answered') or (p_filter='encerrados' and r.status in('closed','cancelled')) or (p_filter='nao-reconhece' and r.kind='nao_reconheco'))
      and (trim(coalesce(p_query,''))='' or position(lower(trim(p_query)) in lower(concat_ws(' ',r.customer_name,r.cpf,r.message,s.name,a.protocol)))>0 or (p_query ~ '^[0-9.[:space:]-]+$' and length(regexp_replace(p_query,'\D','','g'))>=3 and position(regexp_replace(p_query,'\D','','g') in r.cpf)>0))
  )select jsonb_build_object('count',(select count(*) from filtered),'items',coalesce((select jsonb_agg(to_jsonb(r)) from(select * from filtered order by created_at desc,id desc limit p_page_size offset (p_page-1)*p_page_size)r),'[]'::jsonb)));
end $$;
revoke all on function public.customer_request_inbox_page(text,text,uuid,integer,integer) from public,anon;
grant execute on function public.customer_request_inbox_page(text,text,uuid,integer,integer) to authenticated;

-- Each visible request has its own page; one long conversation cannot hide the others.
create function public.customer_request_history_pages(p_request_ids uuid[],p_focus uuid default null,p_page integer default 1)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
  if not exists(select 1 from public.user_memberships m where m.user_id=(select auth.uid()) and m.active and m.role='operator') then raise exception 'operator access required' using errcode='42501'; end if;
  if p_request_ids is null or cardinality(p_request_ids)>50 or p_page is null or p_page<1 or p_page>1000000 then raise exception 'invalid page' using errcode='22023'; end if;
  return(with ranked as materialized(
    select e.id,e.request_id,e.actor_kind,e.event_type,e.body,e.created_at,
      row_number() over(partition by e.request_id order by e.created_at desc,e.id desc) rn,
      count(*) over(partition by e.request_id) total
    from public.customer_request_events e where e.request_id=any(p_request_ids)
  ), pages as(
    select request_id,max(total) total,jsonb_agg(jsonb_build_object('id',id,'request_id',request_id,'actor_kind',actor_kind,'event_type',event_type,'body',body,'created_at',created_at) order by created_at desc,id desc)
      filter(where rn>(case when request_id=p_focus then p_page-1 else 0 end)*20 and rn<=(case when request_id=p_focus then p_page else 1 end)*20) items
    from ranked group by request_id
  )select coalesce(jsonb_object_agg(request_id,jsonb_build_object('count',total,'items',coalesce(items,'[]'::jsonb))),'{}'::jsonb) from pages);
end $$;
revoke all on function public.customer_request_history_pages(uuid[],uuid,integer) from public,anon;
grant execute on function public.customer_request_history_pages(uuid[],uuid,integer) to authenticated;
