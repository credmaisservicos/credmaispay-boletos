-- requires: store-agenda.sql
select set_config('qa.bulk.'||name,gen_random_uuid()::text,true)
from unnest(array['first','second','foreign','converted','linked']) names(name);

insert into public.pre_applications(id,store_id,status,full_name,cpf,phone,consent_at,created_at)
select current_setting('qa.bulk.'||name)::uuid,
  current_setting('qa.ag.'||case when name='foreign' then 'other_store' else 'store' end)::uuid,
  case when name='converted' then 'converted' else 'new' end,
  'Ficha QA '||name, case when name='linked' then '19100000001' else '52998224725' end,
  '11900000001',now(),now()-interval '1 hour'
from unnest(array['first','second','foreign','converted','linked']) names(name);

insert into public.applications(store_id,customer_id,created_by,request_key,status,proposed_sale_amount_cents,
  proposed_installment_count,proposed_installment_cents,proposed_first_due_on,consent_at,submitted_at)
values (current_setting('qa.ag.store')::uuid,current_setting('qa.ag.customer')::uuid,current_setting('qa.ag.admin')::uuid,
  gen_random_uuid(),'submitted',10000,1,10000,current_date+15,now(),now());

set local role authenticated;
do $$
declare first_id uuid := current_setting('qa.bulk.first')::uuid;
  second_id uuid := current_setting('qa.bulk.second')::uuid;
  seller uuid := current_setting('qa.ag.seller')::uuid;
begin
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.cashier'),'aal','aal2')::text,true);
  begin
    perform public.bulk_store_pre_applications(array[first_id],'discard');
    raise exception 'cashier discarded a ficha';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.admin'),'aal','aal2')::text,true);
  begin
    perform public.bulk_store_pre_applications(array[first_id,first_id],'assign',seller);
    raise exception 'duplicate ficha allowed in a batch';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.bulk_store_pre_applications(array[first_id,current_setting('qa.bulk.foreign')::uuid],'discard');
    raise exception 'mixed units allowed';
  exception when insufficient_privilege then null; end;
  if not exists(select 1 from public.pre_applications where id=first_id and status='new') then raise exception 'mixed-unit batch was not atomic'; end if;
  begin
    perform public.bulk_store_pre_applications(array[first_id,current_setting('qa.bulk.linked')::uuid],'discard');
    raise exception 'ficha with a linked request was discarded';
  exception when no_data_found then null; end;
  begin
    perform public.bulk_store_pre_applications(array[current_setting('qa.bulk.converted')::uuid],'assign',seller);
    raise exception 'converted ficha was assigned';
  exception when no_data_found then null; end;

  if public.bulk_store_pre_applications(array[first_id,second_id],'assign',seller)<>2 then raise exception 'assignment count is not exact'; end if;
  if (select count(*) from public.pre_applications where id in (first_id,second_id) and assigned_staff_id=seller)<>2 then
    raise exception 'assignment did not update every eligible ficha';
  end if;
  if public.bulk_store_pre_applications(array[first_id,second_id],'discard')<>2 then raise exception 'discard did not update both fichas'; end if;
end;
$$;
reset role;
do $$
begin
  if (select count(*) from public.audit_events where store_id=current_setting('qa.ag.store')::uuid and event_type='pre_application.bulk_discarded' and details->>'count'='2')<>1 then
    raise exception 'discard batch must be audited once';
  end if;
end;
$$;
