-- Synthetic authorization test; the SQL test runner rolls this transaction back.
begin;
insert into auth.users(id,email) values
  ('99000000-0000-4000-8000-000000000031','operator-admin-announcement@qa.invalid'),
  ('99000000-0000-4000-8000-000000000032','operator-finance-announcement@qa.invalid'),
  ('99000000-0000-4000-8000-000000000033','operator-analyst-announcement@qa.invalid');
insert into public.stores(id,name,slug) values
  ('99000000-0000-4000-8000-000000000034','QA announcement target','qa-announcement-role-990000000034');
insert into public.user_memberships(user_id,role,operator_role) values
  ('99000000-0000-4000-8000-000000000031','operator','admin'),
  ('99000000-0000-4000-8000-000000000032','operator','finance'),
  ('99000000-0000-4000-8000-000000000033','operator','analyst');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"99000000-0000-4000-8000-000000000032","role":"authenticated","aal":"aal2"}',true);
do $$begin
  begin
    perform public.create_announcement('QA targeted finance','Test only','store',null,'99000000-0000-4000-8000-000000000034');
    raise exception 'finance published a store announcement';
  exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claims','{"sub":"99000000-0000-4000-8000-000000000033","role":"authenticated","aal":"aal2"}',true);
do $$begin
  begin
    perform public.create_scheduled_announcement('QA targeted analyst','Test only','store',null,'99000000-0000-4000-8000-000000000034',now()+interval '1 day');
    raise exception 'analyst scheduled a store announcement';
  exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claims','{"sub":"99000000-0000-4000-8000-000000000031","role":"authenticated","aal":"aal2"}',true);
do $$begin
  if public.create_announcement('QA global admin','Test only','all',null,null) is null then raise exception 'admin announcement was not created'; end if;
  if public.create_scheduled_announcement('QA future admin','Test only','all',null,null,now()+interval '1 day') is null then raise exception 'admin schedule was not created'; end if;
end$$;
reset role;
rollback;
