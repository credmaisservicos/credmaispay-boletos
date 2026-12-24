CREATE OR REPLACE FUNCTION public.stage_store_terms_release(p_id uuid, p_actor uuid, p_units jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
