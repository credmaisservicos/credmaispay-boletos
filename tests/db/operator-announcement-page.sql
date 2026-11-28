-- requires: store-modules.sql
do $$
declare
  v_operator uuid := current_setting('qa.sm.operator')::uuid;
  v_owner uuid := current_setting('qa.sm.user_a')::uuid;
  v_store uuid := current_setting('qa.sm.store_a')::uuid;
  v_shared uuid;
  v_segment uuid;
  v_direct uuid;
  v_expected_stores bigint;
  v_result jsonb;
begin
  create temporary table qa_announcement_audience(id uuid default gen_random_uuid()) on commit drop;
  insert into qa_announcement_audience select gen_random_uuid() from generate_series(1,1005);
  insert into auth.users(id,email) select id,'qa-ann-'||id||'@example.invalid' from qa_announcement_audience;
  insert into public.stores(id,name,slug,active,segment)
  select id,'Loja comunicado QA','qa-ann-'||id,true,'otica' from qa_announcement_audience;
  insert into public.stores(name,slug,active,segment)
  values ('Loja QA excluída','loja-teste-qa-ann-'||gen_random_uuid(),true,'otica'),
    ('Loja QA inativa','qa-ann-inativa-'||gen_random_uuid(),false,'otica');

  insert into public.store_announcements(title,body,audience,created_by,created_at,visible_from)
  select 'Comunicado QA '||n,'Texto sintético do comunicado QA','all',v_operator,
    statement_timestamp()-interval '1 day'-n*interval '1 hour',statement_timestamp()-interval '1 day'-n*interval '1 hour'
  from generate_series(1,55) n;
  select id into strict v_shared from public.store_announcements where title='Comunicado QA 1';
  update public.store_announcements set visible_from=statement_timestamp()+interval '1 day' where id=v_shared;
  update public.store_announcements set cancelled_at=statement_timestamp() where title='Comunicado QA 2';
  insert into public.store_announcements(title,body,audience,segment,created_by,created_at,visible_from)
  values ('Segmento QA','Texto de segmento para QA','segment','otica',v_operator,statement_timestamp(),statement_timestamp())
  returning id into v_segment;
  insert into public.store_announcements(title,body,audience,store_id,created_by,created_at,visible_from)
  values ('Unidade QA','Texto de unidade para QA','store',v_store,v_operator,statement_timestamp(),statement_timestamp())
  returning id into v_direct;
  insert into public.store_announcement_reads(announcement_id,user_id,store_id)
  select v_shared,id,id from qa_announcement_audience;
  insert into public.store_announcement_reads(announcement_id,user_id,store_id)
  select v_shared,v_owner,id from qa_announcement_audience limit 1;
  select count(*) into v_expected_stores from public.stores where active and slug not like 'loja-teste-qa-%';

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_operator)::text,true);
  set local role authenticated;
  v_result:=public.operator_announcement_page();
  if jsonb_array_length(v_result->'rows')<>50 or v_result->>'count' is distinct from '57'
    or v_result->>'read_total' is distinct from '1005' or v_result->>'scheduled' is distinct from '1'
    or v_result->>'cancelled' is distinct from '1' then
    raise exception 'announcement metrics or page were truncated';
  end if;
  if not exists(select 1 from jsonb_array_elements(v_result->'rows') r
    where r->>'id'=v_shared::text and r->>'read_count'='1005' and r->>'target_count'=v_expected_stores::text)
    or not exists(select 1 from jsonb_array_elements(v_result->'rows') r where r->>'id'=v_segment::text and r->>'target_count'='1005')
    or not exists(select 1 from jsonb_array_elements(v_result->'rows') r where r->>'id'=v_direct::text and r->>'target_count'='1'
      and r->>'target_name'='Store modules QA A') then
    raise exception 'audience totals, native store names or unique reads were lost';
  end if;
  v_result:=public.operator_announcement_page(1000);
  if v_result->>'page' is distinct from '2' or jsonb_array_length(v_result->'rows')<>7
    or v_result->'rows'->6->>'title' is distinct from 'Comunicado QA 55' then
    raise exception 'historical announcements are missing from the second page';
  end if;
  reset role;

  update public.user_memberships set operator_role='finance' where user_id=v_operator;
  set local role authenticated;
  if public.operator_announcement_page()->>'count' is distinct from '57' then
    raise exception 'finance operator lost read access to announcements';
  end if;
  begin
    perform public.edit_store_announcement(v_direct,'Título teste','Texto teste',null,null,null,null);
    raise exception 'finance operator edited an announcement';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.update_store_announcement(v_direct,'Título teste','Texto teste',null);
    raise exception 'finance operator used the legacy edit action';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.cancel_store_announcement(v_direct,'Motivo sintético');
    raise exception 'finance operator cancelled an announcement';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.duplicate_admin_announcement(v_direct,false,statement_timestamp()+interval '2 days');
    raise exception 'finance operator duplicated an announcement';
  exception when insufficient_privilege then null;
  end;
  reset role;
  update public.user_memberships set operator_role='admin' where user_id=v_operator;
  set local role authenticated;
  perform public.edit_store_announcement(v_direct,'Título editado QA','Texto editado QA',null,null,null,null);
  perform public.cancel_store_announcement(v_direct,'Motivo sintético');
  if not exists(select 1 from public.store_announcements a where a.id=v_direct and a.title='Título editado QA' and a.cancelled_at is not null) then
    raise exception 'admin edits or cancellation stopped working';
  end if;
  reset role;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_owner)::text,true);
  set local role authenticated;
  begin
    perform public.operator_announcement_page();
    raise exception 'store user obtained operator announcement reporting';
  exception when insufficient_privilege then null;
  end;
  reset role;
end;
$$;
