-- requires: store-network-access.sql

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.operator'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
select public.set_store_network_admin(current_setting('qa.net.root')::uuid, current_setting('qa.net.owner')::uuid);
reset role;

insert into public.audit_events (store_id, actor_id, event_type, details, created_at) values
  (current_setting('qa.net.branch')::uuid, current_setting('qa.net.local')::uuid, 'qa.branch_action', '{"cpf": "secret"}', now() + interval '1 minute'),
  (current_setting('qa.net.branch')::uuid, current_setting('qa.net.operator')::uuid, 'qa.operator_action', '{}', now() + interval '2 minutes'),
  (current_setting('qa.net.branch')::uuid, current_setting('qa.net.local')::uuid, 'document.accessed', '{}', now() + interval '3 minutes'),
  (current_setting('qa.net.branch')::uuid, current_setting('qa.net.operator')::uuid, 'contract.identity_evidence_opened', '{}', now() + interval '3 minutes'),
  (current_setting('qa.net.branch')::uuid, null, 'qa.system_action', '{}', now() + interval '4 minutes'),
  (current_setting('qa.net.other')::uuid, current_setting('qa.net.local')::uuid, 'qa.other_store', '{}', now() + interval '5 minutes');

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.owner'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
do $$
declare branch uuid := current_setting('qa.net.branch')::uuid; denied uuid; seen text[];
begin
  select array_agg(a.event_type || ':' || coalesce(a.actor_name, '-') order by a.created_at desc) into seen
  from public.network_activity(branch) a where a.event_type like 'qa.%' or a.event_type in ('document.accessed', 'contract.identity_evidence_opened');
  if seen is distinct from array['qa.system_action:-', 'qa.operator_action:CredMaisPay', 'qa.branch_action:' || current_setting('qa.net.local') || '@example.invalid'] then
    raise exception 'wrong activity: %', seen;
  end if;
  if (select count(*) from public.network_activity(branch, current_setting('qa.net.local')::uuid)) <> 1 then raise exception 'person filter is wrong'; end if;
  foreach denied in array array[current_setting('qa.net.other')::uuid, current_setting('qa.net.inactive')::uuid, null] loop
    begin
      perform public.network_activity(denied);
      raise exception 'activity outside the active network';
    exception when insufficient_privilege then null;
    end;
  end loop;
end
$$;
reset role;

-- The administrator of one branch does not read the network, not even the own branch, through this function.
select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.local'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
do $$
begin
  perform public.network_activity(current_setting('qa.net.branch')::uuid);
  raise exception 'branch administrator read the network activity';
exception when insufficient_privilege then null;
end
$$;
reset role;
