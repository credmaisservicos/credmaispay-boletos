CREATE OR REPLACE FUNCTION public.claim_field_ficha_confirmation(p_id uuid) RETURNS boolean
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with claimed as (
    update public.pre_applications pa
    set field_confirmation_claimed_at = now()
    where pa.id = p_id
      and pa.source = 'equipe_rua'
      and pa.upload_session_id is not null
      and pa.field_agent_id = (select private.current_field_agent())
      and pa.field_confirmation_claimed_at is null
    returning 1
  )
  select exists(select 1 from claimed);
$$;
