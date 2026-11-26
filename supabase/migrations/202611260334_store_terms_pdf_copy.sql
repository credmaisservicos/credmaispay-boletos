create table private.store_terms_pdf_copies (
  acceptance_id uuid primary key references public.store_terms_acceptances(id),
  recipient text not null,
  pdf_bytes bytea,
  pdf_sha256 text generated always as (encode(extensions.digest(pdf_bytes,'sha256'),'hex')) stored,
  next_attempt_at timestamptz not null default now(),
  first_claim_at timestamptz,
  claim_id uuid,
  claim_until timestamptz,
  email_accepted_at timestamptz
);
alter table private.store_terms_pdf_copies enable row level security;
revoke all on private.store_terms_pdf_copies from public,anon,authenticated,service_role;
create index store_terms_pdf_copies_pending_idx on private.store_terms_pdf_copies(next_attempt_at,acceptance_id)
  where email_accepted_at is null;

create function private.store_terms_pdf_evidence(a public.store_terms_acceptances)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('document_version',a.document_version,'document_sha256',a.document_sha256,
    'rendered_body',a.rendered_body,'rendered_sha256',a.rendered_sha256,
    'commercial_annex',a.commercial_annex,'commercial_annex_sha256',a.commercial_annex_sha256,
    'accepted_at',a.accepted_at,'representative_name',a.representative_name,'representative_cpf_masked',a.representative_cpf_masked,
    'representative_role',a.representative_role,'authority_declaration',a.authority_declaration,'ip',host(a.ip),'aal',a.aal);
$$;
revoke all on function private.store_terms_pdf_evidence(public.store_terms_acceptances) from public,anon,authenticated,service_role;

create function public.claim_store_terms_pdf_copy(p_claim uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_copy private.store_terms_pdf_copies;
begin
  if (select auth.role()) is distinct from 'service_role' or p_claim is null then
    raise exception 'service role and claim required' using errcode='42501';
  end if;
  update private.store_terms_pdf_copies q set claim_id=p_claim,claim_until=now()+interval '2 minutes',
      first_claim_at=coalesce(q.first_claim_at,now())
  where q.acceptance_id=(
    select c.acceptance_id from private.store_terms_pdf_copies c
    where c.email_accepted_at is null and c.next_attempt_at<=now()
      and (c.claim_until is null or c.claim_until<=now())
      and (c.pdf_bytes is null or c.first_claim_at is null or c.first_claim_at>now()-interval '23 hours')
    order by c.next_attempt_at,c.acceptance_id limit 1 for update skip locked
  ) returning q.* into v_copy;
  if not found then return null; end if;
  -- Resend deduplicates for 24 hours. Keep a margin for processing and clock differences.
  return (select jsonb_build_object('acceptance_id',a.id,'recipient',v_copy.recipient,
    'evidence',case when v_copy.pdf_bytes is null then private.store_terms_pdf_evidence(a) end,
    'pdf_base64',encode(v_copy.pdf_bytes,'base64'),'pdf_sha256',v_copy.pdf_sha256,
    'may_email',v_copy.first_claim_at>now()-interval '23 hours')
    from public.store_terms_acceptances a where a.id=v_copy.acceptance_id);
end;
$$;

create function public.save_store_terms_pdf_copy(p_acceptance uuid,p_claim uuid,p_pdf_base64 text)
returns text language plpgsql security definer set search_path='' as $$
declare v_bytes bytea; v_hash text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_pdf_base64 is null or length(p_pdf_base64)>1398104 then return null; end if;
  v_bytes:=decode(p_pdf_base64,'base64');
  if substring(v_bytes from 1 for 5)<>convert_to('%PDF-','UTF8') or octet_length(v_bytes)>1048576 then return null; end if;
  update private.store_terms_pdf_copies set pdf_bytes=v_bytes where acceptance_id=p_acceptance and claim_id=p_claim
    and claim_until>now() and (pdf_bytes is null or pdf_bytes=v_bytes) returning pdf_sha256 into v_hash;
  return v_hash;
end;
$$;

create function public.finish_store_terms_pdf_copy(p_acceptance uuid,p_claim uuid,p_outcome text)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_store uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_outcome is null or p_outcome not in ('accepted','failed','unknown','skipped') then return false; end if;
  update private.store_terms_pdf_copies set claim_id=null,claim_until=null,next_attempt_at=now()+interval '15 minutes',
    email_accepted_at=case when p_outcome='accepted' then now() end where acceptance_id=p_acceptance and claim_id=p_claim
    and claim_until>now() and (p_outcome<>'accepted' or pdf_bytes is not null);
  if not found then return false; end if;
  if p_outcome='accepted' then
    select store_id into v_store from public.store_terms_acceptances where id=p_acceptance;
    insert into public.audit_events(store_id,event_type,details)
    values(v_store,'store.terms_pdf_email_accepted',jsonb_build_object('acceptance_id',p_acceptance));
  end if;
  return true;
end;
$$;

revoke all on function public.claim_store_terms_pdf_copy(uuid),public.save_store_terms_pdf_copy(uuid,uuid,text),
  public.finish_store_terms_pdf_copy(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.claim_store_terms_pdf_copy(uuid),public.save_store_terms_pdf_copy(uuid,uuid,text),
  public.finish_store_terms_pdf_copy(uuid,uuid,text) to service_role;

create or replace function public.store_terms_evidence_for_pdf(p_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_acceptance public.store_terms_acceptances; v_copy private.store_terms_pdf_copies;
begin
  select * into v_acceptance from public.store_terms_acceptances e where e.id=p_id and (
    (select private.operator_can('admin')) or (e.store_id=(select private.current_store_id()) and (select private.is_store_admin()))
  );
  if not found then return null; end if;
  select * into v_copy from private.store_terms_pdf_copies where acceptance_id=p_id;
  if found and v_copy.pdf_bytes is null then return jsonb_build_object('pdf_pending',true); end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_acceptance.store_id,(select auth.uid()),'store.terms_pdf_accessed',jsonb_build_object('acceptance_id',v_acceptance.id));
  if v_copy.pdf_bytes is not null then
    return jsonb_build_object('pdf_base64',encode(v_copy.pdf_bytes,'base64'),'pdf_sha256',v_copy.pdf_sha256);
  end if;
  return private.store_terms_pdf_evidence(v_acceptance);
end;
$$;

create or replace function public.finish_store_terms_signing(p_offer uuid,p_actor uuid,p_id uuid,p_phone_hash text,p_email_hash text,
  p_ip inet,p_user_agent text,p_aal text)
returns text language plpgsql security definer set search_path='' as $$
declare v_challenge private.store_terms_signing_challenges; v_context record; v_offer public.store_terms_offers; v_acceptance uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_ip is null or p_aal is null or p_aal not in ('aal1','aal2') then return 'unavailable'; end if;
  select * into v_challenge from private.store_terms_signing_challenges
    where id=p_id and offer_id=p_offer and actor_id=p_actor for update;
  if not found then return 'unavailable'; end if;
  select * into v_context from private.available_store_terms_offer(v_challenge.store_id,p_actor) where offer_id=p_offer;
  if not found or v_context.email<>v_challenge.email or v_context.phone<>v_challenge.phone then return 'unavailable'; end if;
  if v_challenge.consumed_at is not null then return 'accepted'; end if;
  if v_challenge.created_at<=now()-interval '10 minutes' then return 'expired'; end if;
  if v_challenge.attempts>=5 then return 'locked'; end if;
  if p_phone_hash is distinct from v_challenge.phone_hash or p_email_hash is distinct from v_challenge.email_hash then
    update private.store_terms_signing_challenges set attempts=attempts+1 where id=p_id;
    return 'wrong_code';
  end if;
  select * into v_offer from public.store_terms_offers where id=p_offer;
  insert into public.store_terms_acceptances(store_id,document_id,document_version,document_sha256,
    rendered_body,commercial_annex,accepted_by,representative_name,representative_cpf_masked,representative_role,authority_declaration,ip,user_agent,aal)
  values(v_offer.store_id,v_offer.document_id,v_context.version,v_context.document_hash,
    v_offer.rendered_body,v_offer.commercial_annex,p_actor,v_offer.representative_name,v_offer.representative_cpf_masked,v_offer.representative_role,
    'Declaro que tenho poderes para representar a loja e aceito o contrato apresentado e seus anexos.',p_ip,left(coalesce(p_user_agent,''),512),p_aal)
  on conflict(store_id,document_id,accepted_by) do nothing returning id into v_acceptance;
  if v_acceptance is not null then
    insert into private.store_terms_pdf_copies(acceptance_id,recipient) values(v_acceptance,v_challenge.email);
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_offer.store_id,p_actor,'store.terms_accepted',jsonb_build_object('acceptance_id',v_acceptance,'offer_id',p_offer,
      'version',v_context.version,'document_sha256',v_context.document_hash,'authority_verified_by',v_offer.authority_verified_by));
  end if;
  update private.store_terms_signing_challenges set consumed_at=now() where id=p_id;
  return 'accepted';
end;
$$;

notify pgrst,'reload schema';
