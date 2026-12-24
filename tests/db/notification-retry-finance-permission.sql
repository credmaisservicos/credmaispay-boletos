-- The retry RPC is finance-only, including after generated SQL source synchronization.
do $$
declare
  v_analyst uuid := gen_random_uuid();
  v_finance uuid := gen_random_uuid();
  v_missing_job uuid := gen_random_uuid();
begin
  insert into auth.users(id,email) values
    (v_analyst,v_analyst||'@example.invalid'),
    (v_finance,v_finance||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values
    (v_analyst,'operator','analyst'),
    (v_finance,'operator','finance');

  perform set_config('request.jwt.claims',jsonb_build_object(
    'role','authenticated','aal','aal2','sub',v_analyst)::text,true);
  set local role authenticated;
  begin
    perform public.retry_notification_job(v_missing_job);
    raise exception 'analyst was allowed to retry a notification';
  exception when invalid_authorization_specification then null;
  end;

  perform set_config('request.jwt.claims',jsonb_build_object(
    'role','authenticated','aal','aal2','sub',v_finance)::text,true);
  begin
    perform public.retry_notification_job(v_missing_job);
    raise exception 'missing notification job unexpectedly existed';
  exception when no_data_found then null;
  end;
  reset role;
end;
$$;
