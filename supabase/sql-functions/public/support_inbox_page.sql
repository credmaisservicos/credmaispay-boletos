CREATE OR REPLACE FUNCTION public.support_inbox_page(p_filter text DEFAULT 'abertos'::text, p_query text DEFAULT ''::text, p_store_id uuid DEFAULT NULL::uuid, p_page integer DEFAULT 1, p_page_size integer DEFAULT 50) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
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
