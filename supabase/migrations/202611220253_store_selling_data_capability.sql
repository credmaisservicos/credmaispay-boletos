-- Enforce the selling capability at the database boundary for proposal and analysis data.
drop policy applications_update on public.applications;
create policy applications_update on public.applications for update to authenticated
  using (store_id = (select private.current_store_id())
    and (select private.store_can('vender'))
    and status = any (array['draft', 'needs_information'])
    and ((select private.store_sees_all()) or created_by = (select auth.uid())))
  with check (store_id = (select private.current_store_id())
    and (select private.store_can('vender'))
    and status = any (array['draft', 'needs_information'])
    and ((select private.store_sees_all()) or created_by = (select auth.uid())));

drop policy customers_update on public.customers;
create policy customers_update on public.customers for update to authenticated
  using (store_id = (select private.current_store_id())
    and ((select private.is_operator()) or ((select private.store_can('vender')) and (select private.store_can('clientes')))))
  with check (store_id = (select private.current_store_id())
    and ((select private.is_operator()) or ((select private.store_can('vender')) and (select private.store_can('clientes')))));

drop policy application_decisions_read on public.application_decisions;
create policy application_decisions_read on public.application_decisions for select to authenticated using (
  (select private.is_operator())
  or (store_id = (select private.current_store_id())
    and (select private.store_can('vender'))
    and ((select private.store_sees_all()) or exists (
      select 1 from public.applications a where a.id = application_decisions.application_id and a.created_by = (select auth.uid())
    )))
);

drop policy application_messages_read on public.application_messages;
create policy application_messages_read on public.application_messages for select to authenticated using (
  (select private.is_operator())
  or (store_id = (select private.current_store_id())
    and (select private.store_can('vender'))
    and ((select private.store_sees_all()) or exists (
      select 1 from public.applications a where a.id = application_messages.application_id and a.created_by = (select auth.uid())
    )))
);

drop policy application_message_attachments_read on public.application_message_attachments;
create policy application_message_attachments_read on public.application_message_attachments for select to authenticated using (
  (select private.is_operator())
  or (store_id = (select private.current_store_id())
    and (select private.store_can('vender'))
    and ((select private.store_sees_all()) or exists (
      select 1 from public.applications a where a.id = application_message_attachments.application_id and a.created_by = (select auth.uid())
    )))
);

create or replace function public.post_application_message(p_application_id uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_app public.applications;
  v_side text;
  v_body text := trim(coalesce(p_body, ''));
begin
  if length(v_body) not between 1 and 2000 then raise exception 'invalid message' using errcode = '22023'; end if;
  select * into v_app from public.applications where id = p_application_id;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  if (select private.is_operator()) then
    v_side := 'operator';
  elsif v_app.store_id = (select private.current_store_id())
    and (select private.store_can('vender'))
    and ((select private.store_sees_all()) or v_app.created_by = (select auth.uid())) then
    v_side := 'store';
  else
    raise exception 'access denied' using errcode = '42501';
  end if;
  if (select count(*) from public.application_messages where author_id = (select auth.uid()) and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'too many messages' using errcode = '54000';
  end if;
  insert into public.application_messages (application_id, store_id, author_id, author_side, body)
  values (v_app.id, v_app.store_id, (select auth.uid()), v_side, v_body);
  if v_side = 'operator' then
    perform private.notify_store(v_app.store_id, 'application.message', '/loja/solicitacoes/' || v_app.id, v_app.id,
      jsonb_build_object('preview', left(v_body, 120), 'protocol', v_app.protocol));
  else
    perform private.notify_operators(v_app.store_id, 'application.message', '/operador/solicitacoes/' || v_app.id, v_app.id,
      jsonb_build_object('preview', left(v_body, 120), 'protocol', v_app.protocol));
  end if;
end; $$;
revoke all on function public.post_application_message(uuid, text) from public, anon;
grant execute on function public.post_application_message(uuid, text) to authenticated;

create or replace function public.post_application_attachment(p_application_id uuid, p_object_path text, p_mime text, p_size bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_app public.applications;
  v_side text;
  v_body constant text := 'Arquivo anexado.';
  v_message uuid;
  v_id uuid;
begin
  select * into v_app from public.applications where id = p_application_id;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  if (select private.is_operator()) then
    v_side := 'operator';
  elsif v_app.store_id = (select private.current_store_id())
    and (select private.store_can('vender'))
    and ((select private.store_sees_all()) or v_app.created_by = (select auth.uid())) then
    v_side := 'store';
  else
    raise exception 'access denied' using errcode = '42501';
  end if;
  if p_object_path is null or left(p_object_path, 74) <> v_app.store_id::text || '/' || v_app.id::text || '/' then
    raise exception 'invalid path' using errcode = '22023';
  end if;
  if (select count(*) from public.application_messages where author_id = (select auth.uid()) and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'too many messages' using errcode = '54000';
  end if;
  if (select count(*) from public.application_message_attachments where application_id = v_app.id) >= 50 then
    raise exception 'too many attachments' using errcode = '22023';
  end if;
  insert into public.application_messages (application_id, store_id, author_id, author_side, body)
  values (v_app.id, v_app.store_id, (select auth.uid()), v_side, v_body) returning id into v_message;
  insert into public.application_message_attachments (message_id, application_id, store_id, object_path, mime_type, file_size_bytes, uploaded_by)
  values (v_message, v_app.id, v_app.store_id, p_object_path, p_mime, p_size, (select auth.uid())) returning id into v_id;
  if v_side = 'operator' then
    perform private.notify_store(v_app.store_id, 'application.message', '/loja/solicitacoes/' || v_app.id, v_app.id,
      jsonb_build_object('preview', left(v_body, 120), 'protocol', v_app.protocol));
  else
    perform private.notify_operators(v_app.store_id, 'application.message', '/operador/solicitacoes/' || v_app.id, v_app.id,
      jsonb_build_object('preview', left(v_body, 120), 'protocol', v_app.protocol));
  end if;
  return v_id;
end; $$;
revoke all on function public.post_application_attachment(uuid, text, text, bigint) from public, anon;
grant execute on function public.post_application_attachment(uuid, text, text, bigint) to authenticated;
