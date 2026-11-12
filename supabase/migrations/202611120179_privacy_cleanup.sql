-- Privacy cleanup: reaper for unregistered support attachments, and team counters that only count
-- tasks the caller can see (operator_tasks_read: created by or assigned to the caller).

-- Old support files without a support_attachments row: upload succeeded but registration (and the
-- cleanup) failed, or the ticket was deleted (rows cascade, files stay). Registered files are never selected.
create or replace function public.orphan_support_attachment_objects(p_limit integer default 100)
returns table (object_name text)
language sql stable security definer set search_path = '' as $$
  select o.name
  from storage.objects o
  where o.bucket_id = 'support-attachments'
    and o.created_at < now() - interval '1 day'
    and o.name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](png|jpg|pdf)$'
    and not exists (
      select 1 from public.support_attachments a where a.object_path = o.name
    )
  order by o.created_at
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
$$;
revoke all on function public.orphan_support_attachment_objects(integer) from public, anon, authenticated;
grant execute on function public.orphan_support_attachment_objects(integer) to service_role;

-- by_person follows the operator_tasks read policy: other operators' private tasks are not counted.
create or replace function public.operator_task_team_counts()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'unassigned', (select count(*) from public.operator_tasks where done_at is null and assignee_id is null and created_by = (select auth.uid())),
    'done_week', (select count(*) from public.operator_tasks where done_at >= now() - interval '7 days'),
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
