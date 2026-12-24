CREATE OR REPLACE FUNCTION public.store_signup_public_status(p_token text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_row public.store_signup_requests; v_next public.store_signup_requests; v_depth integer := 0;
begin
  if coalesce(p_token, '') !~ '^[A-Za-z0-9_-]{32}$' then return jsonb_build_object('found', false); end if;
  select * into v_row from public.store_signup_requests where status_token_hash = private.signup_token_hash(p_token);
  if not found then return jsonb_build_object('found', false); end if;
  loop
    -- A request waiting for correction is the current state, even if an older revision exists.
    exit when v_row.status = 'needs_correction';
    select * into v_next from public.store_signup_requests where parent_request_id = v_row.id order by submitted_at desc limit 1;
    exit when not found or v_depth >= 10;
    v_row := v_next;
    v_depth := v_depth + 1;
  end loop;
  return jsonb_build_object('found', true, 'name', v_row.data ->> 'name', 'status', v_row.status,
    'submitted_at', v_row.submitted_at, 'reviewed_at', v_row.reviewed_at, 'revision', v_depth > 0,
    'reason', case when v_row.status in ('needs_correction', 'rejected') then v_row.reason end);
end; $_$;
