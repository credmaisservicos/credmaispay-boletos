insert into auth.users(id,email) values
  ('f8140000-0000-4000-8000-000000000001','preapproval-analyst@qa.invalid'),
  ('f8140000-0000-4000-8000-000000000002','preapproval-finance@qa.invalid');
insert into public.user_memberships(user_id,role,operator_role) values
  ('f8140000-0000-4000-8000-000000000001','operator','analyst'),
  ('f8140000-0000-4000-8000-000000000002','operator','finance');
insert into public.cpf_preapprovals(id,cpf,amount_cents,max_installments,valid_until,reminded_at) values
  ('f8140000-0000-4000-8000-000000000011','00000814011',110000,4,(now() at time zone 'America/Sao_Paulo')::date+2,now()),
  ('f8140000-0000-4000-8000-000000000012','00000814012',220000,6,(now() at time zone 'America/Sao_Paulo')::date+2,now()),
  ('f8140000-0000-4000-8000-000000000013','00000814013',330000,8,(now() at time zone 'America/Sao_Paulo')::date+3,now());

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"f8140000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}',true);
do $$begin
  begin
    perform public.operator_change_preapproval_batch(array['f8140000-0000-4000-8000-000000000011']::uuid[],array[current_date+2],'revoke');
    raise exception 'finance accessed preapproval batch';
  exception when insufficient_privilege then null; end;
end$$;

select set_config('request.jwt.claims','{"sub":"f8140000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}',true);
do $$
declare
  v_due date:=(now() at time zone 'America/Sao_Paulo')::date+2;
  v_ids uuid[]:=array['f8140000-0000-4000-8000-000000000011','f8140000-0000-4000-8000-000000000012','f8140000-0000-4000-8000-000000000013']::uuid[];
begin
  begin
    perform public.operator_change_preapproval_batch(array[v_ids[1],v_ids[1]],array[v_due,v_due],'extend');
    raise exception 'duplicate selections accepted';
  exception when invalid_parameter_value then null; end;
  if public.operator_change_preapproval_batch(v_ids,array[v_due,v_due,v_due],'extend')<>2
    or public.operator_change_preapproval_batch(v_ids,array[v_due,v_due,v_due],'extend')<>0 then
    raise exception 'extension applied to stale offers or replayed';
  end if;
  if not exists(select 1 from public.cpf_preapprovals where id=v_ids[1] and valid_until=v_due+30 and amount_cents=110000 and max_installments=4 and reminded_at is null)
    or not exists(select 1 from public.cpf_preapprovals where id=v_ids[3] and valid_until=v_due+1 and reminded_at is not null) then
    raise exception 'extension incorrectly changed terms or reminders';
  end if;
  if public.operator_change_preapproval_batch(v_ids,array[v_due+30,v_due+30,v_due],'revoke')<>2
    or public.operator_change_preapproval_batch(v_ids,array[v_due+30,v_due+30,v_due],'revoke')<>0 then
    raise exception 'revocation applied to stale offers or replayed';
  end if;
  if exists(select 1 from public.cpf_preapprovals where id=v_ids[3] and revoked_at is not null) then
    raise exception 'unreviewed offer was revoked';
  end if;
end$$;
reset role;

do $$begin
  if (select count(*) from public.audit_events where actor_id='f8140000-0000-4000-8000-000000000001'
    and event_type in('preapproval.extended','preapproval.revoked'))<>4 then
    raise exception 'batch audit incomplete or duplicated';
  end if;
end$$;
