-- requires: multiple-units.sql
-- Team of an extra unit: people linked by store_branch_access appear for the unit's administrator only.
select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','sub',current_setting('qa.mu.owner'),'role','authenticated')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.mu.sb'))::text,true);
set local role authenticated;
do $$declare ids uuid[]; begin
  select array_agg(user_id) into ids from public.unit_linked_access(current_setting('qa.mu.sb')::uuid);
  if ids is null or array_length(ids,1)<>2 or not (current_setting('qa.mu.owner')::uuid=any(ids)) or not (current_setting('qa.mu.mixed')::uuid=any(ids)) then raise exception 'unit B linked people wrong: %',ids; end if;
  if current_setting('qa.mu.staffa')::uuid=any(ids) then raise exception 'person without access to B listed'; end if;
  begin perform * from public.unit_linked_access(current_setting('qa.mu.sa')::uuid); raise exception 'foreign unit A listed through the header of B'; exception when insufficient_privilege then null; end;
end$$;
reset role;
-- A request on unit A cannot ask for B, and the first unit has no linked people.
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.mu.sa'))::text,true);
set local role authenticated;
do $$declare blocked boolean:=false; begin
  begin perform * from public.unit_linked_access(current_setting('qa.mu.sb')::uuid); exception when insufficient_privilege then blocked:=true; end;
  if not blocked then raise exception 'unit B listed through the header of A'; end if;
  if exists(select 1 from public.unit_linked_access(current_setting('qa.mu.sa')::uuid)) then raise exception 'unit A has no linked people'; end if;
end$$;
reset role;
-- Staff of a unit never lists the team.
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.mu.staffa'),'role','authenticated')::text,true);
set local role authenticated;
do $$declare blocked boolean:=false; begin
  begin perform * from public.unit_linked_access(current_setting('qa.mu.sa')::uuid); exception when insufficient_privilege then blocked:=true; end;
  if not blocked then raise exception 'staff listed linked access'; end if;
end$$;
reset role;
