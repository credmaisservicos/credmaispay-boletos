-- Security review fixes: operator attachments without CPF in object keys, separate customer and
-- operator attachment limits, audit of operator uploads, team counters limited to visible tasks,
-- and a fresh expiry reminder when a preapproval validity changes.

-- Operator files sent with a customer reply: same key layout as the customer flow
-- (requests/<request_id>/<uuid>.<ext>), only while the request is still open, with audit.
create or replace function public.register_operator_request_attachment(p_request_id uuid, p_object_path text, p_mime text, p_size bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_cpf text; v_id uuid;
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  select cpf into v_cpf from public.customer_requests where id = p_request_id and status not in ('closed', 'cancelled') for update;
  if v_cpf is null then raise exception 'request not found or closed' using errcode = 'P0002'; end if;
  if coalesce(p_object_path, '') !~ ('^requests/' || p_request_id::text || '/[0-9a-f-]{36}[.](png|jpg|pdf)$') then
    raise exception 'invalid path' using errcode = '22023';
  end if;
  if (select count(*) from public.customer_request_attachments where request_id = p_request_id and uploaded_by_operator) >= 10 then
    raise exception 'too many attachments' using errcode = '22023';
  end if;
  insert into public.customer_request_attachments (request_id, cpf, object_path, mime_type, file_size_bytes, uploaded_by_operator, uploaded_by)
  values (p_request_id, v_cpf, p_object_path, p_mime, p_size, true, (select auth.uid()))
  returning id into v_id;
  insert into public.audit_events (actor_id, event_type, details)
  values ((select auth.uid()), 'operator_attachment.registered', jsonb_build_object('attachment_id', v_id, 'request_id', p_request_id));
  return v_id;
end$$;
revoke all on function public.register_operator_request_attachment(uuid, text, text, bigint) from public, anon;
grant execute on function public.register_operator_request_attachment(uuid, text, text, bigint) to authenticated;

-- Customer versions: operator uploads are neither replaceable by the customer nor part of the customer's limits.
create or replace function public.register_customer_attachment_version(p_token text,p_request_id uuid,p_previous_id uuid,p_object_path text,p_mime text,p_size bigint)
returns text language plpgsql security definer set search_path='' as $$
declare v_cpf text:=private.customer_session_cpf(p_token); v_new uuid;
begin
  if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if v_cpf is null then return 'invalid_session'; end if;
  perform id from public.customer_requests where id=p_request_id and cpf=v_cpf and status<>'cancelled' for update;
  if not found then return 'not_found'; end if;
  if coalesce(p_object_path,'') !~ ('^requests/'||p_request_id::text||'/[0-9a-f-]{36}[.](png|jpg|pdf)$') or p_mime is null or p_mime not in('image/png','image/jpeg','application/pdf') or p_size is null or p_size not between 1 and 10485760 then return 'invalid'; end if;
  if p_previous_id is not null then
    perform id from public.customer_request_attachments where id=p_previous_id and request_id=p_request_id and cpf=v_cpf and superseded_by is null and not uploaded_by_operator for update;
    if not found then return 'invalid_previous'; end if;
  elsif (select count(*) from public.customer_request_attachments where request_id=p_request_id and superseded_by is null and not uploaded_by_operator)>=5 then return 'too_many'; end if;
  if (select count(*) from public.customer_request_attachments where request_id=p_request_id and not uploaded_by_operator)>=20 then return 'too_many'; end if;
  insert into public.customer_request_attachments(request_id,cpf,object_path,mime_type,file_size_bytes) values(p_request_id,v_cpf,p_object_path,p_mime,p_size) returning id into v_new;
  if p_previous_id is not null then update public.customer_request_attachments set superseded_by=v_new where id=p_previous_id; end if;
  insert into public.audit_events(event_type,details) values('customer_attachment.registered',jsonb_build_object('attachment_id',v_new,'request_id',p_request_id,'supersedes',p_previous_id));
  return 'ok';
end $$;
revoke all on function public.register_customer_attachment_version(text,uuid,uuid,text,text,bigint) from public,anon,authenticated;
grant execute on function public.register_customer_attachment_version(text,uuid,uuid,text,text,bigint) to service_role;

-- Team counters: "unassigned" follows the operator_tasks read policy (own or assigned to the caller),
-- so it no longer counts other operators' private reminders. With no assignee that means own tasks.
create or replace function public.operator_task_team_counts()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'unassigned', (select count(*) from public.operator_tasks where done_at is null and assignee_id is null and created_by = (select auth.uid())),
    'done_week', (select count(*) from public.operator_tasks where done_at >= now() - interval '7 days'),
    'by_person', coalesce((select jsonb_agg(row_to_json(r) order by r.open desc) from (
      select coalesce(t.assignee_id, t.created_by) user_id, coalesce(m.display_name, 'Operador') name, count(*) open,
             count(*) filter (where t.due_at < now()) overdue
      from public.operator_tasks t
      left join public.user_memberships m on m.user_id = coalesce(t.assignee_id, t.created_by) and m.role = 'operator'
      where t.done_at is null
      group by 1, 2
      limit 20) r), '[]'::jsonb));
end$$;
revoke all on function public.operator_task_team_counts() from public, anon;
grant execute on function public.operator_task_team_counts() to authenticated;

-- Preapproval: a new validity gets a new expiry reminder.
create or replace function public.update_preapproval(p_id uuid, p_amount_cents bigint, p_max_installments smallint, p_valid_until date)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if coalesce(p_amount_cents, 0) not between 100 and 100000000 or (p_max_installments is not null and p_max_installments not between 1 and 24)
     or p_valid_until is null or p_valid_until < (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'invalid preapproval' using errcode = '22023';
  end if;
  update public.cpf_preapprovals set amount_cents = p_amount_cents, max_installments = p_max_installments, valid_until = p_valid_until,
    reminded_at = case when valid_until is distinct from p_valid_until then null else reminded_at end
  where id = p_id and revoked_at is null;
  if not found then raise exception 'preapproval not found' using errcode = 'P0002'; end if;
end$$;
revoke all on function public.update_preapproval(uuid, bigint, smallint, date) from public, anon;
grant execute on function public.update_preapproval(uuid, bigint, smallint, date) to authenticated;

notify pgrst, 'reload schema';
