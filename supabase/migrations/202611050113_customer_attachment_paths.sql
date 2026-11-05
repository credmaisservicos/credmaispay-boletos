-- Keep CPF out of object keys while preserving old registered paths during deployment rollback.
alter table public.customer_request_attachments
  drop constraint customer_request_attachments_object_path_check;

alter table public.customer_request_attachments
  add constraint customer_request_attachments_object_path_check
  check (
    object_path ~ '^[0-9]{11}/[0-9a-f-]{36}[.](png|jpg|pdf)$'
    or object_path ~ '^requests/[0-9a-f-]{36}/[0-9a-f-]{36}[.](png|jpg|pdf)$'
  );

create or replace function public.register_customer_attachment(
  p_token text,
  p_request_id uuid,
  p_object_path text,
  p_mime text,
  p_size bigint
)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_cpf text := private.customer_session_cpf(p_token);
  v_request_id uuid;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if v_cpf is null then return 'invalid_session'; end if;
  select id into v_request_id from public.customer_requests where id = p_request_id and cpf = v_cpf for update;
  if not found then return 'not_found'; end if;
  if coalesce(p_object_path, '') !~ ('^requests/' || p_request_id::text || '/[0-9a-f-]{36}[.](png|jpg|pdf)$')
    and (coalesce(p_object_path, '') !~ '^[0-9]{11}/[0-9a-f-]{36}[.](png|jpg|pdf)$'
      or left(p_object_path, 12) <> (v_cpf || '/')) then
    return 'invalid';
  end if;
  if (select count(*) from public.customer_request_attachments where request_id = p_request_id) >= 5 then return 'too_many'; end if;
  insert into public.customer_request_attachments (request_id, cpf, object_path, mime_type, file_size_bytes)
  values (p_request_id, v_cpf, p_object_path, p_mime, p_size);
  return 'ok';
end; $$;
revoke all on function public.register_customer_attachment(text, uuid, text, text, bigint) from public, anon, authenticated;
grant execute on function public.register_customer_attachment(text, uuid, text, text, bigint) to service_role;

-- Reap only old, unregistered files. Registered documents remain subject to the still-pending
-- business retention schedule and are never selected by this function.
create function public.orphan_customer_attachment_objects(p_limit integer default 100)
returns table (object_name text)
language sql stable security definer set search_path = '' as $$
  select o.name
  from storage.objects o
  where o.bucket_id = 'customer-attachments'
    and o.created_at < now() - interval '1 hour'
    and (
      o.name ~ '^[0-9]{11}/[0-9a-f-]{36}[.](png|jpg|pdf)$'
      or o.name ~ '^requests/[0-9a-f-]{36}/[0-9a-f-]{36}[.](png|jpg|pdf)$'
    )
    and not exists (
      select 1 from public.customer_request_attachments a where a.object_path = o.name
    )
  order by o.created_at
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
$$;
revoke all on function public.orphan_customer_attachment_objects(integer) from public, anon, authenticated;
grant execute on function public.orphan_customer_attachment_objects(integer) to service_role;
