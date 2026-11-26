-- requires: customer-timeline.sql
insert into auth.users(id, email) values ('99000000-0000-4000-8000-000000000089','test-notification-links@qa.invalid');
insert into public.user_memberships(user_id, role, operator_role)
values ('99000000-0000-4000-8000-000000000089','operator','admin');

select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
select set_config('qa.notice.request', public.customer_create_request(current_setting('qa.timeline.token'), 'duvida',
  current_setting('qa.timeline.sale')::uuid, 'Pergunta sintética para o operador'), true);
reset role;

do $$
begin
  if not exists (
    select 1 from public.user_notifications
    where user_id = '99000000-0000-4000-8000-000000000089'
      and event_type = 'customer.request' and details->>'request_id' = current_setting('qa.notice.request')
  ) then raise exception 'request notification missing its exact target'; end if;
end
$$;
