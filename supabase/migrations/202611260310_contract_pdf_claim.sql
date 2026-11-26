create table private.contract_pdf_claims (
  sale_id uuid primary key references public.sale_contracts(sale_id) on delete cascade,
  claim_id uuid not null,
  expires_at timestamptz not null
);
alter table private.contract_pdf_claims enable row level security;
create policy contract_pdf_claims_no_client_access on private.contract_pdf_claims using (false) with check (false);
revoke all on private.contract_pdf_claims from public,anon,authenticated,service_role;

create function public.claim_contract_pdf(p_sale_id uuid,p_body_sha256 text,p_claim_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare v_status text; v_sha256 text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select status,body_sha256 into v_status,v_sha256 from public.sale_contracts where sale_id=p_sale_id for update;
  if v_status='accepted' then return 'accepted'; end if;
  if v_status is distinct from 'pending' or v_sha256 is distinct from p_body_sha256 then return 'text_changed'; end if;
  -- Retain a crashed claim for longer than the five-minute acceptance-evidence window.
  insert into private.contract_pdf_claims as claims(sale_id,claim_id,expires_at)
    values(p_sale_id,p_claim_id,now()+interval '6 minutes')
    on conflict(sale_id) do update set claim_id=excluded.claim_id,expires_at=excluded.expires_at
    where claims.expires_at<=now();
  if found then return 'ready'; end if;
  return 'processing';
end;
$$;

create function public.release_contract_pdf(p_sale_id uuid,p_claim_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  delete from private.contract_pdf_claims where sale_id=p_sale_id and claim_id=p_claim_id;
end;
$$;

revoke all on function public.claim_contract_pdf(uuid,text,uuid),public.release_contract_pdf(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_contract_pdf(uuid,text,uuid),public.release_contract_pdf(uuid,uuid) to service_role;

notify pgrst,'reload schema';
