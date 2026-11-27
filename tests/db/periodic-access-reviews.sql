-- requires: store-agenda.sql
-- requires: operator-task-queue.sql
reset role;
update public.user_memberships set operator_role='admin' where user_id=current_setting('qa.tq.c')::uuid;
insert into public.audit_events(store_id,actor_id,event_type,created_at)
values(current_setting('qa.ag.other_store')::uuid,current_setting('qa.ag.other_admin')::uuid,'security.access_reviewed',now()-interval '90 days');

set local role authenticated;
do $$
declare flag jsonb;
begin
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.seller'),'aal','aal2')::text,true);
  begin
    perform public.record_access_review('store');
    raise exception 'seller recorded an access review';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.admin'),'aal','aal2')::text,true);
  if public.access_review_status('store')->>'reviewed_at' is not null then raise exception 'store read another unit review'; end if;
  if not public.record_access_review('store') or not public.record_access_review('store') then raise exception 'store review did not save'; end if;
  flag:=public.access_review_status('store');
  if flag->>'due' is distinct from 'false' or (flag->>'due_at')::timestamptz is distinct from now()+interval '90 days' then
    raise exception 'wrong next check date';
  end if;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.other_admin'),'aal','aal2')::text,true);
  if public.access_review_status('store')->>'due' is distinct from 'true' then raise exception 'day 90 did not show a reminder'; end if;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.tq.a'),'aal','aal2')::text,true);
  begin
    perform public.access_review_status('operator');
    raise exception 'analyst read the operator review';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.tq.c'),'aal','aal2')::text,true);
  if public.access_review_status('operator')->>'due' is distinct from 'true' then raise exception 'operator inherited store review'; end if;
  if not public.record_access_review('operator') then raise exception 'operator review did not save'; end if;
end;
$$;
reset role;
do $$begin
  if (select count(*) from public.audit_events where store_id=current_setting('qa.ag.store')::uuid and event_type='security.access_reviewed')<>1 then
    raise exception 'repeated review confirmation must be idempotent';
  end if;
end$$;
