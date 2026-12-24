CREATE OR REPLACE FUNCTION public.rate_application(p_application_id uuid, p_rating integer, p_comment text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_application public.applications;
begin
  select * into v_application from public.applications where id = p_application_id;
  if not found or v_application.store_id is distinct from (select private.current_store_id()) then raise exception 'application not found' using errcode = '42501'; end if;
  if v_application.status not in ('approved', 'rejected', 'needs_information', 'sale_completed') then
    raise exception 'no decision yet' using errcode = '22023';
  end if;
  if p_rating not between 1 and 5 or length(coalesce(p_comment, '')) > 500 then raise exception 'invalid rating' using errcode = '22023'; end if;
  insert into public.application_ratings (application_id, store_id, rating, comment, created_by)
  values (p_application_id, v_application.store_id, p_rating, nullif(trim(coalesce(p_comment, '')), ''), (select auth.uid()));
exception when unique_violation then raise exception 'already rated' using errcode = '23505';
end; $$;
