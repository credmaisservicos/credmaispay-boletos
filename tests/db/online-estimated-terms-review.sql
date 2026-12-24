-- requires: online-intake-handoff.sql
-- The same recommendation must never approve terms estimated by the online form.
update public.platform_settings set auto_approve_enabled=true, auto_approve_max_cents=1000000 where singleton;
insert into public.application_ai_reviews(application_id,store_id,recommendation,summary,model,documents_ok,documents_read_complete)
select id,store_id,'approve','Intake QA','qa',true,true from public.applications
where id in (current_setting('qa.online.app')::uuid,current_setting('qa.online.manual')::uuid);
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
declare
  online_id uuid:=current_setting('qa.online.app')::uuid;
  manual_id uuid:=current_setting('qa.online.manual')::uuid;
begin
  if public.auto_approve_application(online_id) is distinct from 'termos_estimados' then
    raise exception 'online estimate must be routed to an analyst';
  end if;
  if not exists(select from public.applications where id=online_id and status='submitted')
    or not exists(select from public.application_ai_reviews where application_id=online_id and auto_result='termos_estimados')
    or exists(select from public.application_decisions where application_id=online_id) then
    raise exception 'estimated terms were decided, or lost their review reason';
  end if;
  if public.auto_approve_application(manual_id) is distinct from 'documentos' then
    raise exception 'the proposal priced by the store must retain the ordinary grouped statement check';
  end if;
end $$;
reset role;
