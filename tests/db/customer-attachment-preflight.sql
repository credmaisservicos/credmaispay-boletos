do $$
declare
  v_owner text := '19100000227';
  v_other text := '19100000308';
  v_request uuid := gen_random_uuid();
  v_stranger_request uuid := gen_random_uuid();
  v_attachment uuid;
  v_previous uuid;
  v_token text := repeat('a',43);
begin
  insert into public.customer_sessions(cpf,token_hash) values (v_owner,encode(extensions.digest(v_token,'sha256'),'hex'));
  insert into public.customer_requests(id,cpf,customer_name,kind,message) values
     (v_request,v_owner,'QA da solicitação','outro','Anexo local QA'),
     (v_stranger_request,v_other,'Outro cliente QA','outro','Anexo local QA');

  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  if public.register_customer_attachment_version(v_token,v_stranger_request,null,null,null,null) is distinct from 'not_found'
    or public.register_customer_attachment_version(v_token,v_request,null,null,null,null) is distinct from 'ready'
    or public.register_customer_attachment_version(v_token,v_request,gen_random_uuid(),null,null,null) is distinct from 'invalid_previous'
    or exists(select from public.customer_request_attachments where request_id=v_request) then
    raise exception 'preflight must check session ownership, previous file and avoid creating an attachment';
  end if;
  for n in 1..20 loop
    if n=6 and public.register_customer_attachment_version(v_token,v_request,null,null,null,null) is distinct from 'too_many' then
      raise exception 'a sixth active file must be rejected before upload';
    end if;
    v_attachment:=gen_random_uuid();
    if public.register_customer_attachment_version(v_token,v_request,case when n>5 then v_previous else null end,
        'requests/'||v_request||'/'||v_attachment||'.pdf','application/pdf',42) is distinct from 'ok' then
      raise exception 'authorized upload % should register',n;
    end if;
    select id into v_previous from public.customer_request_attachments where object_path='requests/'||v_request||'/'||v_attachment||'.pdf';
  end loop;
  if public.register_customer_attachment_version(v_token,v_request,v_previous,null,null,null) is distinct from 'too_many' then
    raise exception 'a twenty-first version must be rejected before upload';
  end if;
  reset role;
end;
$$;
