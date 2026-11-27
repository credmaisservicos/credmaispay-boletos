-- requires: store-agenda.sql
select set_config('qa.proposal_privacy.' || name, gen_random_uuid()::text, true)
from unnest(array['finance', 'analyst', 'inactive']) as name;
insert into auth.users(id, email)
select id, id::text || '@example.invalid' from (
  select current_setting('qa.proposal_privacy.' || name)::uuid as id
  from unnest(array['finance', 'analyst', 'inactive']) as name
) as actors;
insert into public.user_memberships(user_id, role, operator_role, active)
select current_setting('qa.proposal_privacy.' || name)::uuid, 'operator',
  case when name = 'analyst' then 'analyst' else 'finance' end, name <> 'inactive'
from unnest(array['finance', 'analyst', 'inactive']) as name;

update public.applications set protocol = 'QA-CPF-PROPOSAL'
where id = current_setting('qa.ag.app')::uuid;

select set_config('request.jwt.claims', jsonb_build_object(
  'role', 'authenticated', 'sub', current_setting('qa.proposal_privacy.finance'), 'aal', 'aal2')::text, true);
set local role authenticated;
do $$
declare r jsonb; term text;
begin
  foreach term in array array['Agenda admin customer', 'QA-CPF-PROPOSAL', '(11) 90000-0001', '+55 (11) 90000-0001', 'Agenda QA'] loop
    r := public.application_request_list(p_operator => true, p_query => term);
    if r->>'count' is distinct from '1' or r->'items'->0->>'cpf' is distinct from '***.***.***-01' then
      raise exception 'finance proposal unexpectedly absent or document projection incorrect for %', term;
    end if;
  end loop;
  foreach term in array array['19100000001', '191'] loop
    r := public.application_request_list(p_operator => true, p_query => term);
    if r->>'count' is distinct from '0' or r->'status_counts' <> '{}'::jsonb
        or r->'current_funnel' <> '[0,0,0,0]'::jsonb then
      raise exception 'finance proposal search included a CPF-only match';
    end if;
  end loop;
  begin
    perform public.application_request_list(p_operator => true, p_export => true);
    raise exception 'finance role unexpectedly permitted to export credit proposals';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

select set_config('request.jwt.claims', jsonb_build_object(
  'role', 'authenticated', 'sub', current_setting('qa.proposal_privacy.analyst'), 'aal', 'aal2')::text, true);
set local role authenticated;
do $$
declare r jsonb := public.application_request_list(p_operator => true, p_query => '191', p_export => true);
begin
  if r->>'count' is distinct from '1' or r->'items'->0->>'cpf' is distinct from '19100000001' then
    raise exception 'credit role lost proposal CPF lookup or export';
  end if;
end $$;
reset role;

select set_config('request.jwt.claims', jsonb_build_object(
  'role', 'authenticated', 'sub', current_setting('qa.proposal_privacy.inactive'), 'aal', 'aal2')::text, true);
set local role authenticated;
do $$
begin
  begin
    perform public.application_request_list(p_operator => true);
    raise exception 'inactive role unexpectedly permitted to list proposals';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
select 'QA_OPERATOR_PROPOSAL_CPF_PASS';
