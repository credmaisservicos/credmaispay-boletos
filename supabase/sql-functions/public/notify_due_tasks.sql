CREATE OR REPLACE FUNCTION public.notify_due_tasks() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_count integer;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  with due as (
    update public.operator_tasks set notified_at = now()
    where done_at is null and notified_at is null and due_at <= now()
    returning coalesce(assignee_id, created_by) user_id, title, application_id, sale_id, store_id
  ), inserted as (
    insert into public.user_notifications (user_id, store_id, application_id, event_type, href, details)
    select d.user_id, coalesce(a.store_id, s.store_id, d.store_id), d.application_id, 'task.due',
           case when d.application_id is null and d.sale_id is null then '/operador/tarefas' else '/operador/pendencias' end,
           jsonb_build_object('title', left(d.title, 120))
    from due d left join public.applications a on a.id = d.application_id left join public.sales s on s.id = d.sale_id
    returning 1
  ) select count(*) into v_count from inserted;
  return v_count;
end$$;
