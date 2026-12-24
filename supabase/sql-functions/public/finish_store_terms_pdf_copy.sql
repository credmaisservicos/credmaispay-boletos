CREATE OR REPLACE FUNCTION public.finish_store_terms_pdf_copy(p_acceptance uuid, p_claim uuid, p_outcome text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
