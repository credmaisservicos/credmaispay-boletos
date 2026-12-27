select set_config('qa.customer_activity.owner_cpf','99100000991',true);
select set_config('qa.customer_activity.foreign_cpf','99100000992',true);
select set_config('qa.customer_activity.token',repeat('A',43),true);
select set_config('qa.customer_activity.foreign_token',repeat('B',43),true);
do $$declare notice_id uuid:=gen_random_uuid(); event_at timestamptz;begin
  insert into public.customer_sessions(cpf,token_hash) values
    (current_setting('qa.customer_activity.owner_cpf'),encode(extensions.digest(current_setting('qa.customer_activity.token'),'sha256'),'hex')),
    (current_setting('qa.customer_activity.foreign_cpf'),encode(extensions.digest(current_setting('qa.customer_activity.foreign_token'),'sha256'),'hex'));
  insert into public.customer_notices(id,cpf,kind) values(notice_id,current_setting('qa.customer_activity.owner_cpf'),'preapproval');
  select created_at into strict event_at from public.customer_notices where id=notice_id;
  perform set_config('qa.customer_activity.notice_id',notice_id::text,true);
  perform set_config('qa.customer_activity.event_at',event_at::text,true);
end$$;

set local role anon;
do $$declare
  token text:=current_setting('qa.customer_activity.token');
  foreign_token text:=current_setting('qa.customer_activity.foreign_token');
  notice_id uuid:=current_setting('qa.customer_activity.notice_id')::uuid;
  event_key text:='n-'||current_setting('qa.customer_activity.notice_id');
  event_at timestamptz:=current_setting('qa.customer_activity.event_at')::timestamptz;
  preferences jsonb; notices jsonb;
begin
  if jsonb_array_length(public.customer_announcements_list(token))<>0 then
    raise exception 'customer announcement read exposed unexpected rows';
  end if;
  notices:=public.customer_notices_list(token);
  if not exists(select from jsonb_array_elements(notices) item where item->>'id'=notice_id::text) then
    raise exception 'customer notice read omitted the session-owned row';
  end if;
  if jsonb_array_length(public.customer_notices_list(foreign_token))<>0 then
    raise exception 'customer notice read exposed another customer row';
  end if;
  if public.customer_manage_activity(token,event_key,'read',event_at)<>'ok' then
    raise exception 'customer could not mark own activity read';
  end if;
  preferences:=public.customer_activity_preferences(token);
  if not exists(select from jsonb_array_elements(preferences) item where item->>'event_key'=event_key and item->>'read_at' is not null) then
    raise exception 'read preference was not stored';
  end if;
  if public.customer_manage_activity(token,event_key,'archive',event_at)<>'ok' then
    raise exception 'customer could not archive own activity';
  end if;
  preferences:=public.customer_activity_preferences(token);
  if not exists(select from jsonb_array_elements(preferences) item where item->>'event_key'=event_key and item->>'archived_at' is not null) then
    raise exception 'archive preference was not stored';
  end if;
  if public.customer_manage_activity(token,event_key,'unread',event_at)<>'ok' or public.customer_manage_activity(token,event_key,'restore',event_at)<>'ok' then
    raise exception 'read/unread or archive/restore transition failed';
  end if;
  if public.customer_manage_activity(token,event_key,'read',event_at-interval '1 second')<>'stale' then
    raise exception 'stale event timestamp was accepted';
  end if;
  if public.customer_manage_activity(foreign_token,event_key,'archive',event_at)<>'not_found' then
    raise exception 'foreign customer changed another activity';
  end if;
  if public.customer_manage_activity(token,event_key,'delete',event_at)<>'invalid' then
    raise exception 'unknown activity operation was accepted';
  end if;
  if public.customer_manage_activity(repeat('C',43),event_key,'archive',event_at)<>'invalid_session' then
    raise exception 'unknown customer session was accepted';
  end if;
end
$$;
reset role;
