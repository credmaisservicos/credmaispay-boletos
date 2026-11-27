alter function public.record_data_export(text,text[],integer,boolean,uuid,jsonb) set schema private;
revoke all on function private.record_data_export(text,text[],integer,boolean,uuid,jsonb) from public,anon,authenticated,service_role;

create function public.record_data_export(p_scope text,p_filters text[],p_row_count integer,
  p_full_document boolean default false,p_operator_store uuid default null,p_period jsonb default '{}'::jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_scope in ('operador/vendas','operador/repasses','operador/relatorios','operador/painel','operador/conciliacao')
    and not (select private.operator_can('finance')) then
    raise exception 'export access required' using errcode='42501';
  end if;
  if p_scope in ('operador/auditoria','operador/lojas') and not (select private.operator_can('admin')) then
    raise exception 'export access required' using errcode='42501';
  end if;
  return private.record_data_export(p_scope,p_filters,p_row_count,p_full_document,p_operator_store,p_period);
end;
$$;
revoke all on function public.record_data_export(text,text[],integer,boolean,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.record_data_export(text,text[],integer,boolean,uuid,jsonb) to authenticated;

create or replace function public.customer_data_export(p_cpf text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_original jsonb; v_cpf text:=regexp_replace(coalesce(p_cpf,''),'\D','','g');
begin
  if not (select private.operator_can('admin')) then raise exception 'export access required' using errcode='42501'; end if;
  v_original:=private.customer_data_export(v_cpf);
  return v_original||jsonb_build_object(
    'request_history',coalesce((select jsonb_agg(to_jsonb(e)) from public.customer_request_events e join public.customer_requests r on r.id=e.request_id where r.cpf=v_cpf),'[]'::jsonb),
    'attachment_versions',coalesce((select jsonb_agg(to_jsonb(t)) from (select id,request_id,mime_type,file_size_bytes,created_at,superseded_by from public.customer_request_attachments where cpf=v_cpf) t),'[]'::jsonb),
    'activity_preferences',coalesce((select jsonb_agg(to_jsonb(t)-'cpf') from public.customer_activity_preferences t where cpf=v_cpf),'[]'::jsonb));
end $$;

create or replace function public.operator_payout_page(p_page integer default 1,p_query text default '',
  p_statuses text[] default null,p_store_id uuid default null,p_from date default null,p_to date default null,p_export boolean default false)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
  if p_export is true and not (select private.operator_can('finance')) then
    raise exception 'export access required' using errcode='42501';
  end if;
  return private.payout_search_data(true,p_page,p_query,p_statuses,null,p_store_id,p_from,p_to,p_export);
end $$;

notify pgrst,'reload schema';
