create function private.valid_store_api_key_scopes(p_scopes text[])
returns boolean language sql immutable set search_path='' as $$
  select case when array_ndims(p_scopes)=1 and cardinality(p_scopes) between 1 and 7 then
    array_position(p_scopes,null) is null
    and p_scopes <@ array['clientes:ler','clientes:gravar','produtos:ler','produtos:gravar',
      'solicitacoes:ler','vendas:ler','antecipacoes:ler'] else false end
$$;

-- Secret material is never selectable by an API role. Authentication is added separately.
create table private.api_keys (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  request_id uuid not null,
  name text not null check(length(name) between 1 and 80 and name !~ '[[:cntrl:]]'),
  environment text not null check(environment in ('live','test')),
  prefix text not null check(prefix ~ ('^cmp_'||environment||'_[A-Za-z0-9_-]{8}$')),
  key_hash bytea not null unique check(octet_length(key_hash)=32),
  scopes text[] not null check(private.valid_store_api_key_scopes(scopes)),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  unique(store_id,request_id)
);
create index api_keys_by_unit_idx on private.api_keys (store_id,(revoked_at is not null),created_at desc,id);
alter table private.api_keys enable row level security;
revoke all on private.api_keys from public,anon,authenticated,service_role;
revoke all on function private.valid_store_api_key_scopes(text[]) from public,anon,authenticated,service_role;

create function public.list_store_api_keys(p_store_id uuid)
returns table(id uuid,name text,environment text,prefix text,scopes text[],created_at timestamptz,last_used_at timestamptz,revoked_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
declare v_store uuid:=(select private.current_store_id());
begin
  if v_store is null or p_store_id is distinct from v_store or not (select private.is_store_admin()) then
    raise exception 'unit administrator required' using errcode='42501';
  end if;
  return query select k.id,k.name,k.environment,k.prefix,k.scopes,k.created_at,k.last_used_at,k.revoked_at
    from private.api_keys k where k.store_id=v_store order by (k.revoked_at is not null),k.created_at desc,k.id;
end;
$$;

create function public.create_store_api_key(p_store_id uuid,p_request_id uuid,p_name text,p_environment text,p_scopes text[])
returns text language plpgsql security definer set search_path='' as $$
declare
  v_store uuid:=(select private.current_store_id());
  v_actor uuid:=(select auth.uid());
  v_name text:=btrim(p_name);
  v_scopes text[];
  v_key text;
  v_prefix text;
  v_id uuid;
begin
  if v_store is null or p_store_id is distinct from v_store or v_actor is null or not (select private.is_store_admin())
    or coalesce(public.store_billing_block(v_store),true) then
    raise exception 'active unit administrator required' using errcode='42501';
  end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_request_id is null or v_name is null or length(v_name) not between 1 and 80 or v_name ~ '[[:cntrl:]]'
    or p_environment is null or p_environment not in ('live','test') or not private.valid_store_api_key_scopes(p_scopes) then
    raise exception 'invalid key metadata or scopes' using errcode='22023';
  end if;

  select array_agg(distinct s.scope order by s.scope) into v_scopes from unnest(p_scopes) s(scope);
  v_key:='cmp_'||p_environment||'_'||translate(rtrim(encode(extensions.gen_random_bytes(32),'base64'),'='),'+/','-_');
  v_prefix:=left(v_key,17);
  insert into private.api_keys(store_id,request_id,name,environment,prefix,key_hash,scopes,created_by)
  values(v_store,p_request_id,v_name,p_environment,v_prefix,extensions.digest(v_key,'sha256'),v_scopes,v_actor)
  on conflict(store_id,request_id) do nothing returning id into v_id;
  if v_id is null then return null; end if;

  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,v_actor,'integration.api_key_created',jsonb_build_object('id',v_id,'environment',p_environment,'prefix',v_prefix,'scopes',v_scopes));
  return v_key;
end;
$$;

create function public.revoke_store_api_key(p_store_id uuid,p_key_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  v_store uuid:=(select private.current_store_id());
  v_actor uuid:=(select auth.uid());
  v_prefix text;
  v_environment text;
  v_scopes text[];
begin
  if v_store is null or p_store_id is distinct from v_store or v_actor is null or not (select private.is_store_admin()) then
    raise exception 'unit administrator required' using errcode='42501';
  end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;

  update private.api_keys k set revoked_at=now() where k.store_id=v_store and k.id=p_key_id and k.revoked_at is null
    returning k.prefix,k.environment,k.scopes into v_prefix,v_environment,v_scopes;
  if not found then
    if exists(select 1 from private.api_keys k where k.store_id=v_store and k.id=p_key_id and k.revoked_at is not null) then return true; end if;
    raise exception 'key unavailable' using errcode='42501';
  end if;

  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,v_actor,'integration.api_key_revoked',jsonb_build_object('id',p_key_id,'environment',v_environment,'prefix',v_prefix,'scopes',v_scopes));
  return true;
end;
$$;

revoke all on function public.list_store_api_keys(uuid),public.create_store_api_key(uuid,uuid,text,text,text[]),
  public.revoke_store_api_key(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.list_store_api_keys(uuid),public.create_store_api_key(uuid,uuid,text,text,text[]),
  public.revoke_store_api_key(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
