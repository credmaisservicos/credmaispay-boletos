alter table private.store_terms_release_units add column source_sha256 text check (source_sha256 ~ '^[0-9a-f]{64}$');
alter table private.store_terms_release_units add column acceptance_text text
  check (btrim(acceptance_text)<>'' and acceptance_text !~ '\{\{|\}\}');
alter table public.store_terms_offers add column acceptance_text text
  check (btrim(acceptance_text)<>'' and acceptance_text !~ '\{\{|\}\}');

create function private.store_terms_change_notice_days()
returns integer language sql immutable set search_path='' as $$ select 30 $$;

create or replace function private.check_store_terms_effective_on(p_effective_on date)
returns void language plpgsql set search_path='' as $$
declare v_last date; v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  select max(effective_on) into v_last from public.store_terms_documents where kind='credenciamento';
  if p_effective_on is null or p_effective_on<v_today
    or (v_last is not null and (p_effective_on<=v_last or p_effective_on<v_today+private.store_terms_change_notice_days())) then
    raise exception 'invalid effective date' using errcode='22023';
  end if;
end;
$$;

create function private.store_terms_source_rows(p_effective_on date)
returns table (store_id uuid, representation_id uuid, source_sha256 text, source jsonb)
language sql stable set search_path='' as $$
  select s.id, proof.id,
    encode(extensions.digest(jsonb_build_array(data.source, s.responsible_email, s.responsible_phone,
      proof.reviewed_at, destination.payout_destination)::text,'sha256'),'hex'), data.source
  from public.store_terms_pilot pilot
  join public.stores s on s.id=pilot.store_id and s.active
  cross join public.platform_settings settings
  left join public.stores parent on parent.id=s.parent_store_id and parent.active
  join public.stores destination on destination.id=coalesce(parent.id,s.id)
  left join lateral (
    select p.id,p.reviewed_at from public.store_terms_representation p
    join auth.users u on u.id=p.representative_id and lower(btrim(u.email))=lower(btrim(s.responsible_email))
    where p.store_id=s.id and p.status='approved' and p.reviewed_by is not null and p.reviewed_at is not null
    order by p.reviewed_at desc,p.id limit 1
  ) proof on true
  left join lateral (
    select a.document_version from public.store_terms_acceptances a join public.store_terms_documents d on d.id=a.document_id
    where a.store_id=parent.id and d.kind='credenciamento' and d.effective_on<=p_effective_on
    order by d.effective_on desc,a.accepted_at desc,a.id limit 1
  ) parent_acceptance on true
  cross join lateral (
    select upper(regexp_replace(s.cnpj,'[^0-9A-Za-z]','','g')) as cnpj,
      regexp_replace(s.owner_cpf,'[^0-9]','','g') as owner_cpf,
      regexp_replace(coalesce(s.responsible_cpf,s.owner_cpf),'[^0-9]','','g') as signer_cpf,
      upper(regexp_replace(settings.beneficiary_cnpj,'[^0-9A-Za-z]','','g')) as creditor_cnpj,
      upper(regexp_replace(destination.cnpj,'[^0-9A-Za-z]','','g')) as destination_cnpj,
      regexp_replace(destination.owner_cpf,'[^0-9]','','g') as destination_cpf
  ) identity
  cross join lateral (
    select case
      when s.payout_method='pix' and (s.parent_store_id is null or parent.id is not null)
        and (s.payout_destination,s.payout_pix_key_type)=(destination.payout_destination,destination.payout_pix_key_type)
      then case
        when destination.person_type='pf' and s.payout_pix_key_type='CPF'
          and s.payout_destination=identity.destination_cpf and private.valid_cpf(identity.destination_cpf)
          and identity.destination_cpf=regexp_replace(coalesce(destination.responsible_cpf,destination.owner_cpf),'[^0-9]','','g') then 'CPF'
        when destination.person_type='pj' and s.payout_pix_key_type='CNPJ'
          and s.payout_destination=identity.destination_cnpj and private.valid_cnpj(identity.destination_cnpj) then 'CNPJ'
      end
    end as key_type
  ) pix
  cross join lateral (
    select jsonb_build_object(
      'store_id',s.id,'representation_id',proof.id,'name',s.name,
      'kind',case when s.parent_store_id is null then 'credenciamento' else 'adesao_unidade' end,
      'segment',case when s.segment='outro' then nullif(btrim(s.segment_other),'') else s.segment end,
      'setup_cents',coalesce(s.setup_fee_cents,settings.setup_fee_cents),
      'monthly_cents',coalesce(s.monthly_fee_cents,settings.monthly_fee_cents),
      'commission_bps',coalesce(s.commission_rate_bps,settings.commission_rate_bps),
      'trial_days',s.billing_start_on-(s.created_at at time zone 'America/Sao_Paulo')::date,
      'billing_start_on',s.billing_start_on,'setup_block_days',settings.setup_block_days,
      'approval_valid_days',settings.approval_valid_days,'hours_start',settings.hours_start,'hours_end',settings.hours_end,
      'hours_days',settings.hours_days,'b2b',coalesce(s.segment='pneus',false),
      'variables',jsonb_build_object(
        'empresa.razao_social',nullif(btrim(settings.beneficiary_legal_name),''),
        'empresa.cnpj',case when private.valid_cnpj(identity.creditor_cnpj) then identity.creditor_cnpj end,
        'empresa.endereco',nullif(btrim(settings.beneficiary_address),''),
        'empresa.email_suporte',nullif(btrim(settings.support_email),''),
        'empresa.telefone_suporte',nullif(btrim(settings.support_phone),''),
        'loja.razao_social',case when s.person_type='pf' then
          case when identity.owner_cpf=identity.signer_cpf then nullif(btrim(s.responsible_name),'') end
          else nullif(btrim(s.legal_name),'') end,
        'loja.documento',case
          when s.person_type='pf' and private.valid_cpf(identity.owner_cpf) then private.person_document('pf',null,identity.owner_cpf)
          when s.person_type='pj' and private.valid_cnpj(identity.cnpj) then 'CNPJ '||identity.cnpj end,
        'loja.endereco',case when nullif(btrim(s.address_line),'') is not null and nullif(btrim(s.address_number),'') is not null
          and nullif(btrim(s.city),'') is not null and nullif(btrim(s.state),'') is not null and nullif(btrim(s.postal_code),'') is not null
          then concat_ws(', ',nullif(btrim(s.address_line),''),nullif(btrim(s.address_number),''),nullif(btrim(s.address_complement),''),
            nullif(btrim(s.neighborhood),''),btrim(s.city)||'/'||btrim(s.state),btrim(s.postal_code)) end,
        'responsavel.nome',nullif(btrim(s.responsible_name),''),
        'responsavel.cpf_mascarado',case when private.valid_cpf(identity.signer_cpf) then
          regexp_replace(identity.signer_cpf,'^[0-9]{3}([0-9]{3})([0-9]{3})[0-9]{2}$','***.\1.\2-**') end,
        'unidade.nome',nullif(btrim(s.name),''),'unidade.matriz',nullif(btrim(parent.name),''),
        'unidade.credenciamento_versao',parent_acceptance.document_version,
        'anexo1.pix_tipo',pix.key_type,
        'anexo1.pix_mascarado',case pix.key_type
          when 'CPF' then '***.***.***-'||right(s.payout_destination,2)
          when 'CNPJ' then '**.***.***/****-'||right(s.payout_destination,2) end,
        'anexo1.pix_titular',case when pix.key_type is not null then
          case when destination.person_type='pf' then nullif(btrim(destination.responsible_name),'')
          else nullif(btrim(destination.legal_name),'') end end,
        'anexo1.prazo_aviso_mudanca',private.store_terms_change_notice_days()::text||' dias'
      )
    ) as source
  ) data
  where pilot.enabled and settings.singleton;
$$;

create function public.store_terms_release_sources(p_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(s.source||jsonb_build_object('source_sha256',s.source_sha256)
    order by s.source->>'name',s.store_id) filter (where s.store_id is not null),'[]'::jsonb)
  from public.store_terms_publications p
  left join lateral private.store_terms_source_rows(p.effective_on) s on true
  where p.id=p_id and p.published_at is null and p.withdrawn_at is null and (select private.operator_can('admin'));
$$;

create function public.stage_store_terms_release(p_id uuid,p_actor uuid,p_units jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare v_proposal public.store_terms_publications;
begin
  if (select auth.role()) is distinct from 'service_role' or not exists (
    select 1 from public.user_memberships m where m.user_id=p_actor and m.active and m.role='operator' and m.operator_role='admin'
  ) then raise exception 'administrator required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('store_terms_publication',0));
  select * into v_proposal from public.store_terms_publications where id=p_id for update;
  if not found or v_proposal.published_at is not null or v_proposal.withdrawn_at is not null
    or v_proposal.proposed_by is distinct from p_actor then
    raise exception 'pending proposal unavailable' using errcode='42501';
  end if;
  if jsonb_typeof(p_units) is distinct from 'array' then
    raise exception 'invalid terms unit package' using errcode='22023';
  end if;
  if jsonb_array_length(p_units)=0 then raise exception 'pilot units unavailable' using errcode='55000'; end if;
  if exists(select 1 from private.store_terms_release_units where publication_id=p_id) then
    raise exception 'terms unit package already staged; withdraw and create a new proposal' using errcode='55000';
  end if;
  insert into private.store_terms_release_units(publication_id,store_id,representation_id,source_sha256,
    rendered_body,commercial_annex,acceptance_text)
  select p_id,u.store_id,u.representation_id,u.source_sha256,u.rendered_body,u.commercial_annex,u.acceptance_text
  from jsonb_to_recordset(p_units) as u(store_id uuid,representation_id uuid,source_sha256 text,
    rendered_body text,commercial_annex text,acceptance_text text)
  join private.store_terms_source_rows(v_proposal.effective_on) s using(store_id,representation_id,source_sha256)
  where nullif(btrim(u.acceptance_text),'') is not null;
  if not found or (select count(*) from private.store_terms_release_units where publication_id=p_id)<>jsonb_array_length(p_units)
    or exists(select 1 from public.store_terms_pilot pilot join public.stores s on s.id=pilot.store_id and s.active
      where pilot.enabled and not exists(select 1 from private.store_terms_release_units r where r.publication_id=p_id and r.store_id=pilot.store_id)) then
    raise exception 'terms unit sources changed or are incomplete' using errcode='55000';
  end if;
end;
$$;

create or replace function private.install_store_terms_offers()
returns trigger language plpgsql set search_path='' as $$
begin
  if not private.store_terms_release_ready(new.id) then
    raise exception 'terms release is not ready for every pilot store' using errcode='55000';
  end if;
  insert into public.store_terms_offers(store_id,document_id,representative_id,rendered_body,commercial_annex,acceptance_text,
    representative_name,representative_cpf_masked,representative_role,authority_verified_by,authority_verified_at,authority_proof_id)
  select p.store_id,d.id,p.representative_id,p.rendered_body,p.commercial_annex,r.acceptance_text,p.representative_name,p.representative_cpf_masked,
    'Representante legal',p.reviewed_by,p.reviewed_at,p.representation_id
  from private.ready_store_terms_units(new.id) p
  join public.store_terms_documents d on d.kind=p.document_kind and d.version=new.version
  join private.store_terms_release_units r on r.publication_id=new.id and r.store_id=p.store_id;
  return new;
end;
$$;

create or replace function public.store_terms_signing_context()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',o.id,'version',a.version,'title',a.title,'effective_on',a.effective_on,
    'body',o.rendered_body,'annex',o.commercial_annex,'acceptance_text',o.acceptance_text,'representative_name',o.representative_name,
    'challenge_id',(select c.id from private.store_terms_signing_challenges c where c.store_id=o.store_id
      and c.offer_id=o.id and c.actor_id=o.representative_id and c.consumed_at is null
      and c.created_at>now()-interval '10 minutes' order by c.created_at desc limit 1),
    'accepted',exists(select 1 from public.store_terms_acceptances e
      where e.store_id=o.store_id and e.document_id=o.document_id and e.accepted_by=o.representative_id))
  from private.available_store_terms_offer((select private.current_store_id()),(select auth.uid())) a
  join public.store_terms_offers o on o.id=a.offer_id where (select private.is_store_admin());
$$;

create or replace function private.store_terms_release_ready(p_id uuid)
returns boolean language sql stable set search_path='' as $$
  with pilot as (
    select s.id from public.store_terms_pilot p join public.stores s on s.id=p.store_id where p.enabled and s.active
  )
  select exists(select 1 from private.store_terms_release_clearances c join public.platform_settings s on s.singleton
    where c.publication_id=p_id and c.creditor_cnpj=upper(regexp_replace(s.beneficiary_cnpj,'[^0-9A-Za-z]','','g'))
      and btrim(s.beneficiary_legal_name)<>'' and btrim(s.beneficiary_address)<>''
      and s.support_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
      and regexp_replace(s.support_phone,'[^0-9]','','g') ~ '^[0-9]{10,13}$')
    and exists(select 1 from pilot)
    and not exists(select id from pilot except select store_id from private.ready_store_terms_units(p_id))
    and not exists(
      select 1 from private.store_terms_release_units r
      join public.store_terms_publications p on p.id=r.publication_id
      join pilot on pilot.id=r.store_id
      where r.publication_id=p_id and r.source_sha256 is not null and not exists (
        select 1 from private.store_terms_source_rows(p.effective_on) s
        where (s.store_id,s.representation_id,s.source_sha256)=(r.store_id,r.representation_id,r.source_sha256)
      )
    );
$$;

revoke all on function private.store_terms_change_notice_days(),private.store_terms_source_rows(date),
  public.store_terms_release_sources(uuid),public.stage_store_terms_release(uuid,uuid,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.store_terms_release_sources(uuid) to authenticated;
grant execute on function public.stage_store_terms_release(uuid,uuid,jsonb) to service_role;
