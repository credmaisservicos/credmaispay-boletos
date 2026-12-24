CREATE OR REPLACE FUNCTION public.answer_customer_request(p_id uuid, p_response text, p_close boolean) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  r public.customer_requests;
  v_phone text;
  v_email text;
begin
  if not (select private.is_operator()) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_response is null or length(trim(p_response)) not between 2 and 2000 then
    raise exception 'invalid response' using errcode = '22023';
  end if;
  select * into r from public.customer_requests where id = p_id for update;
  if not found or r.status not in ('open', 'answered') then
    raise exception 'request not open' using errcode = '22023';
  end if;
  update public.customer_requests
    set response = trim(p_response), status = case when p_close then 'closed' else 'answered' end,
      responded_by = (select auth.uid()), responded_at = now()
    where id = r.id;
  select c.phone, c.email into v_phone, v_email from public.customers c
    where c.cpf = r.cpf order by c.updated_at desc, c.id desc limit 1;
  return jsonb_build_object('name', r.customer_name, 'phone', v_phone, 'email', v_email);
end;
$$;
