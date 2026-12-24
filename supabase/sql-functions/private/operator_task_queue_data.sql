CREATE OR REPLACE FUNCTION private.operator_task_queue_data(p_page integer DEFAULT 1, p_query text DEFAULT ''::text, p_status text DEFAULT 'open'::text, p_priority text DEFAULT ''::text, p_scope text DEFAULT 'responsible'::text, p_protocol_type text DEFAULT ''::text, p_protocol_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_uid uuid:=auth.uid();v_start timestamptz:=date_trunc('day',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';v_end timestamptz;v_result jsonb;
begin
 if v_uid is null or not private.is_operator() then raise exception 'operator required' using errcode='42501';end if;
 if p_status is null or p_status not in ('open','overdue','today','upcoming','done') or p_scope is null or p_scope not in ('responsible','created','participating') or p_priority is null or p_priority not in ('','high','normal','low') then raise exception 'invalid filter' using errcode='22023';end if;
 perform private.operator_protocol_context(p_protocol_type,p_protocol_id);
 v_end:=v_start+interval '1 day';
 with visible as (
  select t.*,(t.done_at is null and t.due_at<now()) overdue,coalesce(a.display_name,'Operador '||left(coalesce(t.assignee_id,t.created_by)::text,8)) responsible_name,
   coalesce(c.display_name,'Operador '||left(t.created_by::text,8)) creator_name
  from public.operator_tasks t
  left join public.user_memberships a on a.user_id=coalesce(t.assignee_id,t.created_by)
  left join public.user_memberships c on c.user_id=t.created_by
  where (t.created_by=v_uid or t.assignee_id=v_uid)
   and (p_protocol_id is null or (p_protocol_type='atendimento' and t.customer_request_id=p_protocol_id) or (p_protocol_type='pos-venda' and t.aftersale_event_id=p_protocol_id))
   and (p_scope='participating' or (p_scope='created' and t.created_by=v_uid) or (p_scope='responsible' and coalesce(t.assignee_id,t.created_by)=v_uid))
   and (p_priority='' or t.priority=p_priority)
   and (coalesce(trim(p_query),'')='' or strpos(lower(t.title),lower(left(trim(p_query),100)))>0)
   and case p_status when 'done' then t.done_at is not null
    when 'overdue' then t.done_at is null and t.due_at<now()
    when 'today' then t.done_at is null and t.due_at>=v_start and t.due_at<v_end
    when 'upcoming' then t.done_at is null and t.due_at>=v_end
    else t.done_at is null end
 ), paged as (
  select * from visible order by case priority when 'high' then 0 when 'normal' then 1 else 2 end,due_at,id
  limit 25 offset ((greatest(1,least(coalesce(p_page,1),100000))-1)*25)
 )
 select jsonb_build_object('count',(select count(*) from visible),'items',coalesce((select jsonb_agg(to_jsonb(p) order by case priority when 'high' then 0 when 'normal' then 1 else 2 end,due_at,id) from paged p),'[]'::jsonb),
  'operators',(select coalesce(jsonb_agg(jsonb_build_object('id',m.user_id,'name',coalesce(m.display_name,'Operador '||left(m.user_id::text,8))) order by coalesce(m.display_name,m.user_id::text)),'[]'::jsonb) from public.user_memberships m where m.role='operator' and m.active)) into v_result;
 return v_result;
end$$;
