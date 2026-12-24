CREATE OR REPLACE FUNCTION private.store_terms_source_rows(p_effective_on date) RETURNS TABLE(store_id uuid, representation_id uuid, source_sha256 text, source jsonb)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $_$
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
$_$;
