CREATE OR REPLACE FUNCTION private.guard_operator_task_queue() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
 if tg_op='UPDATE' and (new.id<>old.id or new.created_by<>old.created_by) then
  raise exception 'task identity is immutable' using errcode='42501';
 end if;
 if new.assignee_id is not null and (tg_op='INSERT' or new.assignee_id is distinct from old.assignee_id) then
  if not exists(select 1 from public.user_memberships where user_id=new.assignee_id and role='operator' and active) then
   raise exception 'assignee must be an active operator' using errcode='22023';
  end if;
 end if;
 new.updated_at:=clock_timestamp();
 return new;
end$$;
