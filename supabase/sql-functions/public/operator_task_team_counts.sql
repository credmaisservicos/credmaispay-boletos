CREATE OR REPLACE FUNCTION public.operator_task_team_counts() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'unassigned', (select count(*) from public.operator_tasks where done_at is null and assignee_id is null and created_by = (select auth.uid())),
    'done_week', (select count(*) from public.operator_tasks
                  where done_at >= now() - interval '7 days'
                    and (created_by = (select auth.uid()) or assignee_id = (select auth.uid()))),
    'by_person', coalesce((select jsonb_agg(row_to_json(r) order by r.open desc) from (
      select coalesce(t.assignee_id, t.created_by) user_id, coalesce(m.display_name, 'Operador') name, count(*) open,
             count(*) filter (where t.due_at < now()) overdue
      from public.operator_tasks t
      left join public.user_memberships m on m.user_id = coalesce(t.assignee_id, t.created_by) and m.role = 'operator'
      where t.done_at is null
        and (t.created_by = (select auth.uid()) or t.assignee_id = (select auth.uid()))
      group by 1, 2
      limit 20) r), '[]'::jsonb));
end$$;
