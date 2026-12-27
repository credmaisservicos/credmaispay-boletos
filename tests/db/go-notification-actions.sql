-- requires: store-notification-preferences.sql
-- The runner rolls back this fixture after checking the authenticated update boundary.
insert into public.user_notifications(user_id,store_id,event_type)
values(current_setting('qa.notice.peer')::uuid,current_setting('qa.notice.a')::uuid,'fee.block_warning');
update public.user_notifications
set archived_at=clock_timestamp()
where user_id=current_setting('qa.notice.owner')::uuid and event_type='fee.block_warning';
insert into public.user_notifications(user_id,store_id,event_type)
values(current_setting('qa.notice.owner')::uuid,current_setting('qa.notice.a')::uuid,'fee.block_warning');

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.notice.owner'),'aal','aal2')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.notice.a'))::text,true);
set local role authenticated;
do $$
declare v_owner uuid:=current_setting('qa.notice.owner')::uuid;
begin
  if not private.mfa_satisfied() or public.store_access_terms_required() then
    raise exception 'fixture does not satisfy the action access gate';
  end if;
  update public.user_notifications
  set read_at=clock_timestamp()
  where user_id=(select auth.uid()) and read_at is null and archived_at is null;
  if not exists(select 1 from public.user_notifications where user_id=v_owner and event_type='fee.block_warning' and read_at is not null and archived_at is null) then
    raise exception 'own active unread notification was not marked read';
  end if;
  if not exists(select 1 from public.user_notifications where user_id=v_owner and event_type='fee.block_warning' and archived_at is not null and read_at is null) then
    raise exception 'archived notification changed';
  end if;
end$$;
reset role;
do $$
begin
  if not exists(select 1 from public.user_notifications where user_id=current_setting('qa.notice.peer')::uuid and read_at is null and archived_at is null) then
    raise exception 'another user notification changed';
  end if;
end$$;
