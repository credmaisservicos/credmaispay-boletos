select set_config('qa.customer_sessions_list.owner_cpf','99100000971',true);
select set_config('qa.customer_sessions_list.foreign_cpf','99100000972',true);
select set_config('qa.customer_sessions_list.owner_token',repeat('A',43),true);
select set_config('qa.customer_sessions_list.other_token',repeat('B',43),true);
do $$declare current_id uuid; other_id uuid; expired_id uuid; revoked_id uuid; foreign_id uuid;begin
  insert into public.customer_sessions(cpf,token_hash,user_agent,created_at,last_seen_at,expires_at,remembered,revoked_at) values
    (current_setting('qa.customer_sessions_list.owner_cpf'),encode(extensions.digest(current_setting('qa.customer_sessions_list.owner_token'),'sha256'),'hex'),'owner current',now()-interval '4 days',now()-interval '1 hour',now()+interval '1 day',true,null) returning id into current_id;
  insert into public.customer_sessions(cpf,token_hash,user_agent,created_at,last_seen_at,expires_at,remembered,revoked_at) values
    (current_setting('qa.customer_sessions_list.owner_cpf'),encode(extensions.digest(current_setting('qa.customer_sessions_list.other_token'),'sha256'),'hex'),'owner other',now()-interval '2 days',now()-interval '2 hours',now()+interval '2 days',false,null) returning id into other_id;
  insert into public.customer_sessions(cpf,token_hash,expires_at) values
    (current_setting('qa.customer_sessions_list.owner_cpf'),encode(extensions.digest(repeat('C',43),'sha256'),'hex'),now()-interval '1 second') returning id into expired_id;
  insert into public.customer_sessions(cpf,token_hash,revoked_at) values
    (current_setting('qa.customer_sessions_list.owner_cpf'),encode(extensions.digest(repeat('D',43),'sha256'),'hex'),now()) returning id into revoked_id;
  insert into public.customer_sessions(cpf,token_hash) values
    (current_setting('qa.customer_sessions_list.foreign_cpf'),encode(extensions.digest(repeat('E',43),'sha256'),'hex')) returning id into foreign_id;
  perform set_config('qa.customer_sessions_list.current_id',current_id::text,true);
  perform set_config('qa.customer_sessions_list.other_id',other_id::text,true);
  perform set_config('qa.customer_sessions_list.expired_id',expired_id::text,true);
  perform set_config('qa.customer_sessions_list.revoked_id',revoked_id::text,true);
  perform set_config('qa.customer_sessions_list.foreign_id',foreign_id::text,true);
end$$;

set local role anon;
do $$declare result jsonb; token text:=current_setting('qa.customer_sessions_list.owner_token');begin
  result:=public.customer_sessions_list(token);
  if jsonb_array_length(result)<>2 then raise exception 'customer saw unexpected active session count: %',result; end if;
  if not exists(select 1 from jsonb_array_elements(result) s where s->>'id'=current_setting('qa.customer_sessions_list.current_id') and s->>'current'='true' and s->>'user_agent'='owner current' and s->>'remembered'='true') then
    raise exception 'current session fields were not preserved: %',result;
  end if;
  if not exists(select 1 from jsonb_array_elements(result) s where s->>'id'=current_setting('qa.customer_sessions_list.other_id') and s->>'current'='false') then
    raise exception 'other active own session was omitted: %',result;
  end if;
  if exists(select 1 from jsonb_array_elements(result) s where s->>'id' in (current_setting('qa.customer_sessions_list.expired_id'),current_setting('qa.customer_sessions_list.revoked_id'),current_setting('qa.customer_sessions_list.foreign_id'))) then
    raise exception 'expired, revoked, or foreign session leaked: %',result;
  end if;
  if public.customer_sessions_list(repeat('Z',43)) is not null then raise exception 'unknown session token was accepted'; end if;
end$$;
reset role;
