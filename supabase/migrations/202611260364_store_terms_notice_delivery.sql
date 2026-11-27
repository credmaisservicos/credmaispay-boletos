create table private.store_terms_notice_deliveries (
  offer_id uuid not null references public.store_terms_offers(id),
  channel text not null check (channel in ('email','whatsapp')),
  recipient text not null,
  message_context jsonb not null,
  deadline date not null,
  status text not null default 'pending' check (status in ('pending','sending','accepted','failed','unknown')),
  next_attempt_at timestamptz not null default now(),
  claim_id uuid,
  accepted_at timestamptz,
  primary key(offer_id,channel),
  check ((status='sending')=(claim_id is not null)),
  check ((status='accepted')=(accepted_at is not null))
);
alter table private.store_terms_notice_deliveries enable row level security;
revoke all on private.store_terms_notice_deliveries from public,anon,authenticated,service_role;
create index store_terms_notice_due on private.store_terms_notice_deliveries(next_attempt_at,offer_id,channel)
  where status in ('pending','failed','sending');

create function private.queue_store_terms_change_notice()
returns trigger language plpgsql set search_path='' as $$
begin
  insert into private.store_terms_notice_deliveries(offer_id,channel,recipient,message_context,deadline)
  select new.id,destination.channel,destination.recipient,
    jsonb_build_object('template',template.body,'version',next.version,'effective_on',next.effective_on,
      'notice_days',private.store_terms_change_notice_days(),'before_version',previous.version,
      'before_annex',previous.annex,'after_annex',new.commercial_annex,
      'company',settings.beneficiary_legal_name,'store_name',s.name,
      'store_legal_name',case when s.person_type='pf' then new.representative_name else s.legal_name end,
      'representative_name',new.representative_name),
    next.effective_on-private.store_terms_change_notice_days()
  from public.store_terms_documents next
  join public.store_terms_publications r on r.version=next.version and r.published_at is not null
  join public.store_terms_documents template on template.version=next.version and template.kind='aviso_alteracao'
  join public.stores s on s.id=new.store_id
  cross join public.platform_settings settings
  cross join lateral (
    values ('email',lower(btrim(s.responsible_email))),('whatsapp',regexp_replace(s.responsible_phone,'[^0-9]','','g'))
  ) destination(channel,recipient)
  join lateral (
    select a.commercial_annex as annex, before.version
    from public.store_terms_acceptances a join public.store_terms_documents before on before.id=a.document_id
    where a.store_id=s.id and before.kind=next.kind and before.effective_on<next.effective_on
    order by before.effective_on desc,a.accepted_at desc,a.id limit 1
  ) previous on true
  where next.id=new.document_id and settings.singleton
    and destination.recipient is not null and next.kind in ('credenciamento','adesao_unidade');
  return new;
end;
$$;
create trigger queue_store_terms_change_notice after insert on public.store_terms_offers
  for each row execute function private.queue_store_terms_change_notice();

-- Only a version whose two notices had enough lead time can supersede this unit's earlier terms.
create function private.applicable_store_terms_document(p_store uuid,p_is_branch boolean)
returns setof public.store_terms_documents language sql stable set search_path='' as $$
  select d.*
  from public.store_terms_documents d
  where d.kind=case when p_is_branch then 'adesao_unidade' else 'credenciamento' end
    and d.effective_on<=(now() at time zone 'America/Sao_Paulo')::date
    and not exists (
      select 1 from public.store_terms_offers o join private.store_terms_notice_deliveries n on n.offer_id=o.id
      where o.store_id=p_store and o.document_id=d.id
        and not coalesce(n.status='accepted' and (n.accepted_at at time zone 'America/Sao_Paulo')::date<=n.deadline,false)
    )
  order by d.effective_on desc,d.published_at desc,d.id desc limit 1;
$$;

create or replace function private.store_terms_required(p_store uuid)
returns boolean language sql stable set search_path='' as $$
  select exists (
    select 1 from public.store_terms_pilot p join public.stores s on s.id=p.store_id and s.active
    cross join lateral private.applicable_store_terms_document(s.id,s.parent_store_id is not null) d
    where p.store_id=p_store and p.enabled and not exists (
      select 1 from public.store_terms_acceptances a where a.store_id=s.id and a.document_id=d.id
    )
  );
$$;

create or replace function private.available_store_terms_offer(p_store_id uuid,p_actor uuid)
returns table (offer_id uuid,document_id uuid,version text,title text,document_hash text,effective_on date,phone text,email text)
language sql stable set search_path='' as $$
  select o.id,d.id,d.version,d.title,d.body_sha256,d.effective_on,
    regexp_replace(s.responsible_phone,'[^0-9]','','g'),lower(btrim(s.responsible_email))
  from public.stores s
  join public.store_terms_pilot p on p.store_id=s.id and p.enabled
  cross join lateral private.applicable_store_terms_document(s.id,s.parent_store_id is not null) d
  join public.store_terms_offers o on o.store_id=s.id and o.document_id=d.id and o.representative_id=p_actor
  join auth.users u on u.id=p_actor and lower(btrim(u.email))=lower(btrim(s.responsible_email))
  join public.user_memberships m on m.user_id=u.id and m.active
  where s.id=p_store_id and s.active and length(regexp_replace(s.responsible_phone,'[^0-9]','','g')) in (10,11)
    and s.responsible_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    and ((m.store_id=s.id and m.role='store_admin') or (m.store_id is distinct from s.id
      and m.role in ('store_admin','store_staff') and (
        (m.role='store_admin' and m.store_id=s.parent_store_id and exists(select 1 from public.stores h where h.id=m.store_id and h.active))
        or exists(select 1 from public.store_branch_access a where a.user_id=p_actor and a.store_id=s.id and a.role='store_admin')
      )));
$$;

create or replace function public.store_terms_matrix_history()
returns table(store_id uuid,store_name text,current_version text,accepted_version text,accepted_at timestamptz,acceptance_id uuid)
language sql stable security definer set search_path='' as $$
  select s.id,concat_ws(' · ',s.name,nullif(btrim(s.neighborhood),'')),
    case when p.enabled then d.version end,a.document_version,a.accepted_at,a.id
  from public.stores s
  left join public.store_terms_pilot p on p.store_id=s.id
  left join lateral private.applicable_store_terms_document(s.id,true) d on true
  left join lateral (
    select e.document_version,e.accepted_at,e.id from public.store_terms_acceptances e
    join public.store_terms_documents signed on signed.id=e.document_id and signed.kind='adesao_unidade'
    where e.store_id=s.id order by signed.effective_on desc,e.accepted_at desc,e.id limit 1
  ) a on true
  where s.parent_store_id=(select private.network_root_id()) and s.parent_store_id=(select private.current_store_id())
    and s.active and (select private.is_store_admin()) and (p.enabled or a.id is not null)
  order by s.name,s.id;
$$;

create function public.claim_store_terms_change_notice(p_claim uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_today date:=(now() at time zone 'America/Sao_Paulo')::date; v_claimed jsonb;
begin
  if (select auth.role()) is distinct from 'service_role' or p_claim is null then
    raise exception 'service role required' using errcode='42501';
  end if;
  update private.store_terms_notice_deliveries
    set status='unknown',claim_id=null where status='sending' and next_attempt_at<=now();
  with next as (
      select n.offer_id,n.channel from private.store_terms_notice_deliveries n
      join public.store_terms_offers o on o.id=n.offer_id
      join public.store_terms_pilot p on p.store_id=o.store_id and p.enabled
      join public.stores s on s.id=o.store_id and s.active
      where n.status in ('pending','failed') and n.next_attempt_at<=now() and n.deadline>=v_today
        and n.recipient = case n.channel when 'email' then lower(btrim(s.responsible_email))
          else regexp_replace(s.responsible_phone,'[^0-9]','','g') end
      order by n.deadline,n.next_attempt_at,n.offer_id,n.channel
      limit 1 for update of n skip locked
    ), claimed as (
      update private.store_terms_notice_deliveries n set status='sending',claim_id=p_claim,next_attempt_at=now()+interval '5 minutes'
      from next where (n.offer_id,n.channel)=(next.offer_id,next.channel)
      returning n.*
    )
    select jsonb_build_object('offer_id',offer_id,'channel',channel,'recipient',recipient,'context',message_context)
    into v_claimed from claimed;
  return v_claimed;
end;
$$;

create function public.finish_store_terms_change_notice(p_offer uuid,p_channel text,p_claim uuid,p_outcome text)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_store uuid; v_deadline date;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_outcome not in ('accepted','failed','unknown') then raise exception 'invalid delivery outcome' using errcode='22023'; end if;
  update private.store_terms_notice_deliveries n set status=p_outcome,claim_id=null,
    accepted_at=case when p_outcome='accepted' then now() end,next_attempt_at=now()+interval '5 minutes'
  from public.store_terms_offers o where o.id=n.offer_id and n.offer_id=p_offer and n.channel=p_channel and n.claim_id=p_claim
    and n.status='sending' returning o.store_id,n.deadline into v_store,v_deadline;
  if not found then return false; end if;
  insert into public.audit_events(store_id,event_type,details)
  values(v_store,'store.terms_change_notice',jsonb_build_object('offer_id',p_offer,'channel',p_channel,'outcome',p_outcome,'deadline',v_deadline));
  return true;
end;
$$;

create function public.store_terms_notice_banner()
returns jsonb language sql stable security definer set search_path='' as $$
  select (select jsonb_build_object('version',n->>'version','effective_on',n->>'effective_on')
    from public.store_terms_upcoming_notice() n where n is not null);
$$;
revoke all on function private.queue_store_terms_change_notice(),private.applicable_store_terms_document(uuid,boolean),
  public.claim_store_terms_change_notice(uuid),public.finish_store_terms_change_notice(uuid,text,uuid,text),
  public.store_terms_notice_banner() from public,anon,authenticated,service_role;
grant execute on function public.claim_store_terms_change_notice(uuid),public.finish_store_terms_change_notice(uuid,text,uuid,text) to service_role;
grant execute on function public.store_terms_notice_banner() to authenticated;
