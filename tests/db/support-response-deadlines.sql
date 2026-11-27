do $$
declare
  v_store uuid:=gen_random_uuid(); v_other uuid:=gen_random_uuid();
  v_admin uuid:=gen_random_uuid(); v_owner uuid:=gen_random_uuid(); v_outsider uuid:=gen_random_uuid();
  v_normal uuid:=gen_random_uuid(); v_critical uuid:=gen_random_uuid(); v_listing jsonb;
  v_origin timestamptz:=now();
begin
  if private.support_response_due('2026-12-24 13:00:00+00','normal') is distinct from '2026-12-28 13:00:00+00'::timestamptz
    or private.support_response_due('2026-12-24 13:00:00+00','alta') is distinct from '2026-12-24 17:00:00+00'::timestamptz
    or private.support_response_due('2026-12-24 13:00:00+00','critica') is distinct from '2026-12-24 14:00:00+00'::timestamptz then
    raise exception 'support priority deadlines do not match the holiday calendar and urgency limits';
  end if;
  insert into auth.users(id,email)
  values(v_admin,v_admin||'@example.invalid'),(v_owner,v_owner||'@example.invalid'),(v_outsider,v_outsider||'@example.invalid');
  insert into public.stores(id,name,slug)
  values(v_store,'Unidade Suporte QA',v_store::text),(v_other,'Outra loja QA',v_other::text);
  insert into public.user_memberships(user_id,role,store_id,operator_role)
  values(v_admin,'operator',null,'admin'),(v_owner,'store_admin',v_store,null),(v_outsider,'store_admin',v_other,null);
  insert into public.support_tickets(id,store_id,subject,status,created_by,created_at,last_message_at)
  values(v_normal,v_store,'Prazo normal QA','open',v_owner,v_origin,v_origin),
    (v_critical,v_store,'Prazo crítico QA','open',v_owner,v_origin,v_origin);
  update public.support_tickets set last_message_at=v_origin+interval '10 minutes' where id=v_normal;
  if (select response_waiting_since from public.support_tickets where id=v_normal) is distinct from v_origin then
    raise exception 'a follow-up reset the operator response deadline';
  end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_admin)::text,true);
  set local role authenticated;
  perform public.manage_support_case(v_critical,'escalonar',null,null);
  if public.support_response_deadline(v_critical) is distinct from v_origin+interval '4 hours' then raise exception 'high priority was not effective'; end if;
  perform public.manage_support_case(v_critical,'escalonar',null,null);
  if public.support_response_deadline(v_critical) is distinct from v_origin+interval '1 hour' then raise exception 'critical priority was not effective'; end if;
  v_listing:=public.support_center_page('responder','',v_store,null,null,false,null,1,10);
  if v_listing #>> '{items,0,id}' is distinct from v_critical::text or v_listing #>> '{items,0,response_due_at}' is null then
    raise exception 'operator listing did not surface the real deadline and severity';
  end if;
  perform public.reply_support_case(v_critical,'Resposta QA para a loja',true);
  if public.support_response_deadline(v_critical) is not null then raise exception 'an answered ticket retained an outstanding deadline'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_outsider)::text,true);
  if public.support_response_deadline(v_normal) is not null then raise exception 'operator deadline leaked to the wrong store'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_owner)::text,true);
  if public.support_response_deadline(v_normal) is null then raise exception 'store could not read its own response deadline'; end if;
  perform public.reply_support_case(v_critical,'Novo retorno QA',false);
  if public.support_response_deadline(v_critical) is distinct from v_origin+interval '1 hour' then
    raise exception 'a store reply did not reopen its response window';
  end if;
  reset role;
end;
$$;
