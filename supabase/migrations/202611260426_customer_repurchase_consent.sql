-- Purpose v1: invitations for a new purchase by WhatsApp from the unit the customer selected.
create table private.customer_repurchase_consent_events (
  customer_id uuid not null,
  store_id uuid not null,
  revision integer not null check (revision>0),
  unit_label text not null,
  allowed boolean not null,
  consent_version integer not null check (consent_version=1),
  customer_session_id uuid not null,
  recorded_at timestamptz not null default clock_timestamp(),
  primary key (customer_id,store_id,revision),
  foreign key (customer_id,store_id) references public.customers(id,store_id) on delete cascade
);
alter table private.customer_repurchase_consent_events enable row level security;
create policy customer_repurchase_consent_token_only on private.customer_repurchase_consent_events for all to anon,authenticated
  using (false) with check (false);
revoke all on private.customer_repurchase_consent_events from public,anon,authenticated,service_role;

create function private.customer_repurchase_units(p_cpf text)
returns table (customer_id uuid,store_id uuid,store_label text,has_active_relationship boolean,available boolean,allowed boolean,revision integer)
language sql stable set search_path='' as $$
  select c.id,s.id,concat_ws(' · ',s.name,nullif(s.neighborhood,''),nullif(concat_ws('/',s.city,s.state),'')),
    sale.has_active_relationship,sale.has_active_relationship and not private.contact_channel_blocked(c.cpf,'all'),
    coalesce(e.allowed,false),coalesce(e.revision,0)
  from public.customers c join public.stores s on s.id=c.store_id
  cross join lateral (select s.active and c.archived_at is null and exists(
    select 1 from public.applications a join public.sales v on v.application_id=a.id and v.store_id=a.store_id
    where a.store_id=c.store_id and a.customer_id=c.id and v.status in ('active','paid')) as has_active_relationship) sale
  left join lateral (select l.revision,l.allowed from private.customer_repurchase_consent_events l
    where l.customer_id=c.id and l.store_id=c.store_id order by l.revision desc limit 1) e on true
  where c.cpf=p_cpf and c.full_name<>'Titular anonimizado'
$$;
revoke all on function private.customer_repurchase_units(text) from public,anon,authenticated,service_role;

create function public.customer_repurchase_consents(p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_cpf text:=private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return coalesce((select jsonb_agg(to_jsonb(u)-'customer_id'-'has_active_relationship' order by u.store_label,u.store_id)
    from private.customer_repurchase_units(v_cpf) u where u.has_active_relationship or u.allowed),'[]'::jsonb);
end $$;

create function public.customer_set_repurchase_consent(p_token text,p_store_id uuid,p_version integer,p_expected_revision integer,p_allowed boolean)
returns text language plpgsql security definer set search_path='' as $$
declare v_hash text; v_cpf text; v_session uuid; v_customer_id uuid; v_unit record;
begin
  if coalesce(p_token,'') !~ '^[A-Za-z0-9_-]{43}$' then return 'invalid_session'; end if;
  v_hash:=encode(extensions.digest(p_token,'sha256'),'hex');
  select s.cpf into v_cpf from public.customer_sessions s where s.token_hash=v_hash and s.revoked_at is null and s.expires_at>clock_timestamp();
  if v_cpf is null then return 'invalid_session'; end if;
  if p_store_id is null or p_version is distinct from 1 or p_expected_revision is null or p_expected_revision not between 0 and 2147483646
    or p_allowed is null then return 'invalid'; end if;

  -- Serialize decisions for this exact customer and unit. Recheck the session after acquiring the customer lock.
  select c.id into v_customer_id from public.customers c
    where c.cpf=v_cpf and c.store_id=p_store_id and c.full_name<>'Titular anonimizado' for update;
  if not found then return 'unavailable'; end if;
  select s.id into v_session from public.customer_sessions s
    where s.token_hash=v_hash and s.cpf=v_cpf and s.revoked_at is null and s.expires_at>clock_timestamp() for share;
  if not found then return 'invalid_session'; end if;

  select u.* into v_unit from private.customer_repurchase_units(v_cpf) u where u.customer_id=v_customer_id and u.store_id=p_store_id;
  if not found or (p_allowed and not v_unit.available)
    or (not v_unit.has_active_relationship and v_unit.revision=0) then return 'unavailable'; end if;
  if v_unit.revision<>p_expected_revision and not (v_unit.revision=p_expected_revision+1 and v_unit.allowed=p_allowed) then return 'stale'; end if;
  if v_unit.allowed is distinct from p_allowed then
    insert into private.customer_repurchase_consent_events(customer_id,store_id,revision,unit_label,allowed,consent_version,customer_session_id)
    values(v_customer_id,p_store_id,v_unit.revision+1,v_unit.store_label,p_allowed,p_version,v_session);
  end if;
  return case when p_allowed then 'granted' else 'revoked' end;
end $$;

revoke all on function public.customer_repurchase_consents(text),public.customer_set_repurchase_consent(text,uuid,integer,integer,boolean)
  from public,anon,authenticated,service_role;
grant execute on function public.customer_repurchase_consents(text),public.customer_set_repurchase_consent(text,uuid,integer,integer,boolean) to anon;

-- Include the customer's own choices in the existing self-export, without session identifiers.
alter function public.customer_self_export(text) rename to customer_self_export_before_repurchase_consent;
alter function public.customer_self_export_before_repurchase_consent(text) set schema private;
revoke all on function private.customer_self_export_before_repurchase_consent(text) from public,anon,authenticated,service_role;
create function public.customer_self_export(p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_data jsonb:=private.customer_self_export_before_repurchase_consent(p_token);
begin
  if v_data is null then return null; end if;
  return v_data||jsonb_build_object('convites_de_recompra_whatsapp',coalesce((
    select jsonb_agg(jsonb_build_object('store_id',e.store_id,'unit_label',e.unit_label,'allowed',e.allowed,
      'consent_version',e.consent_version,'recorded_at',e.recorded_at) order by e.recorded_at,e.store_id,e.revision)
    from private.customer_repurchase_consent_events e join public.customers c on c.id=e.customer_id and c.store_id=e.store_id
    where c.cpf=v_data->>'cpf'),'[]'::jsonb));
end $$;
revoke all on function public.customer_self_export(text) from public,anon,authenticated,service_role;
grant execute on function public.customer_self_export(text) to anon,authenticated;

create function private.clear_repurchase_consents_on_identity_removal()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  delete from private.customer_repurchase_consent_events e where e.customer_id=new.id and e.store_id=new.store_id;
  return null;
end $$;
revoke all on function private.clear_repurchase_consents_on_identity_removal() from public,anon,authenticated,service_role;
create trigger customers_clear_repurchase_consents after update of full_name,cpf on public.customers for each row
  when (new.cpf is distinct from old.cpf or (new.full_name='Titular anonimizado' and new.full_name is distinct from old.full_name))
  execute function private.clear_repurchase_consents_on_identity_removal();

notify pgrst,'reload schema';
