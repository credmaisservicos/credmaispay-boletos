CREATE OR REPLACE FUNCTION public.customer_request_history_pages(p_request_ids uuid[], p_focus uuid DEFAULT NULL::uuid, p_page integer DEFAULT 1) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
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
