CREATE OR REPLACE FUNCTION private.queue_store_terms_change_notice() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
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
