CREATE OR REPLACE FUNCTION public.begin_message_template_test(p_key text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_uid uuid := (select auth.uid());
  v_email text;
  v_phone text;
begin
  if v_uid is null or not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_key is null or p_key !~ '^(email|whatsapp)_[a-z0-9_]{3,40}$' then raise exception 'invalid template' using errcode = '22023'; end if;
  -- One counter per administrator: parallel clicks wait for each other instead of passing the limit together.
  perform pg_advisory_xact_lock(hashtextextended('message_template_test:' || v_uid::text, 0));
  delete from public.message_template_tests where actor_id = v_uid and created_at < now() - interval '1 day';
  if (select count(*) from public.message_template_tests where actor_id = v_uid and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'too many tests' using errcode = '54000';
  end if;
  insert into public.message_template_tests (actor_id, template_key) values (v_uid, p_key);
  select u.email into v_email from auth.users u where u.id = v_uid;
  select f.phone into v_phone from auth.mfa_factors f
  where f.user_id = v_uid and f.factor_type = 'phone' and f.status = 'verified'
  order by f.created_at desc limit 1;
  return jsonb_build_object('email', nullif(v_email, ''), 'phone', nullif(v_phone, ''));
end; $_$;
