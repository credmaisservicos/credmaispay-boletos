-- Keep the previous inbox signature for callers that still send the older parameters.
create or replace function public.customer_request_inbox_page(
  p_filter text default 'abertos', p_query text default '', p_store_id uuid default null,
  p_page integer default 1, p_page_size integer default 50
) returns jsonb language sql stable security invoker set search_path = '' as $$
  select public.operator_customer_request_inbox(p_filter, p_query, p_page, p_page_size, p_store_id)
    - array['selected', 'contacts'];
$$;

-- The notification action needs the recipient name and contact channels.
create or replace function public.answer_customer_request(p_id uuid, p_response text, p_close boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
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

-- Preserve explicit metadata reads for the inbox, counts, reports, review and signed downloads.
-- CPF and old object keys with CPF are read only through the authorized operations that use them.
revoke select on public.customer_requests, public.customer_request_attachments from public, anon, authenticated;
revoke select (cpf) on public.customer_requests from public, anon, authenticated;
revoke select (cpf, object_path) on public.customer_request_attachments from public, anon, authenticated;
grant select (
  id, customer_name, store_id, sale_id, kind, message, status, response, responded_by, created_at,
  responded_at, feedback, retention_last_activity_at, assignee_id
) on public.customer_requests to authenticated;
grant select (
  id, request_id, mime_type, file_size_bytes, created_at, superseded_by, storage_removed_at,
  uploaded_by_operator, uploaded_by
) on public.customer_request_attachments to authenticated;

