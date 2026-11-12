-- done_week follows the same visibility as by_person (operator_tasks read policy): only tasks created by
-- or assigned to the caller, so other operators' private tasks are no longer counted. Body copied from
-- 202611120179; only done_week changes. Same signature and return shape: safe before or after the app.
create or replace function public.operator_task_team_counts()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
revoke all on function public.operator_task_team_counts() from public, anon;
grant execute on function public.operator_task_team_counts() to authenticated;

notify pgrst, 'reload schema';
