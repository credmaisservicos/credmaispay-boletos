select set_config('qa.customer_revoke.owner_cpf','99100000981',true);
select set_config('qa.customer_revoke.foreign_cpf','99100000982',true);
select set_config('qa.customer_revoke.owner_token',repeat('A',43),true);
select set_config('qa.customer_revoke.foreign_token',repeat('B',43),true);
do $$declare own_id uuid; foreign_id uuid;begin
  insert into public.customer_sessions(cpf,token_hash) values
    (current_setting('qa.customer_revoke.owner_cpf'),encode(extensions.digest(current_setting('qa.customer_revoke.owner_token'),'sha256'),'hex')),
    (current_setting('qa.customer_revoke.foreign_cpf'),encode(extensions.digest(current_setting('qa.customer_revoke.foreign_token'),'sha256'),'hex'));
  select id into strict own_id from public.customer_sessions where cpf=current_setting('qa.customer_revoke.owner_cpf');
  select id into strict foreign_id from public.customer_sessions where cpf=current_setting('qa.customer_revoke.foreign_cpf');
  perform set_config('qa.customer_revoke.own_id',own_id::text,true);
  perform set_config('qa.customer_revoke.foreign_id',foreign_id::text,true);
end$$;

set local role anon;
do $$declare
  token text:=current_setting('qa.customer_revoke.owner_token');
  own_id uuid:=current_setting('qa.customer_revoke.own_id')::uuid;
  foreign_id uuid:=current_setting('qa.customer_revoke.foreign_id')::uuid;
begin
  if public.customer_session_revoke(token,foreign_id)<>'not_found' then
    raise exception 'customer revoked another customer session';
  end if;
  if public.customer_session_revoke(repeat('C',43),own_id)<>'invalid_session' then
    raise exception 'unknown customer session was accepted';
  end if;
  if public.customer_session_revoke(token,own_id)<>'ok' then
    raise exception 'customer could not revoke own session';
  end if;
end$$;
reset role;
