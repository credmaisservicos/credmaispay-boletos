create or replace function public.operator_referrals(p_status text, p_page integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_read_cpf boolean := coalesce((select private.operator_can('credit')), false);
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'counts', (select coalesce(jsonb_object_agg(status, total), '{}'::jsonb) from (select status, count(*) total from public.referrals group by status) c),
    'total', (select count(*) from public.referrals where p_status is null or status = p_status),
    'rows', coalesce((select jsonb_agg(row_data order by created_at desc, id) from (
      select r.id, r.created_at, jsonb_build_object('id', r.id, 'status', r.status, 'code', r.code, 'created_at', r.created_at,
        'qualified_at', r.qualified_at, 'rewarded_at', r.rewarded_at, 'cancelled_at', r.cancelled_at,
        'note', case when v_read_cpf then r.note else private.operator_function_safe_support_text(r.note) end,
        'referrer_cpf', case when v_read_cpf then r.referrer_cpf else '***.***.***-' || right(r.referrer_cpf, 2) end,
        'referrer_name', coalesce((select c.full_name from public.customers c where c.cpf = r.referrer_cpf order by c.created_at desc limit 1), r.referrer_first_name),
        'referred_name', p.full_name, 'store_id', r.store_id, 'store', st.name,
        'application_id', (select s.application_id from public.sales s where s.id = r.sale_id),
        'rewarded_by', (select u.email from auth.users u where u.id = r.rewarded_by)) row_data
      from public.referrals r join public.pre_applications p on p.id = r.pre_application_id join public.stores st on st.id = r.store_id
      where p_status is null or r.status = p_status
      order by r.created_at desc, r.id limit 50 offset (v_page::bigint - 1) * 50) x), '[]'::jsonb));
end;
$$;
revoke all on function public.operator_referrals(text, integer) from public, anon, authenticated, service_role;
grant execute on function public.operator_referrals(text, integer) to authenticated;

alter function public.record_data_export(text, text[], integer, boolean, uuid, jsonb) rename to record_data_export_before_operator_cpf;
alter function public.record_data_export_before_operator_cpf(text, text[], integer, boolean, uuid, jsonb) set schema private;
revoke all on function private.record_data_export_before_operator_cpf(text, text[], integer, boolean, uuid, jsonb) from public, anon, authenticated, service_role;

create function public.record_data_export(p_scope text, p_filters text[], p_row_count integer,
  p_full_document boolean default false, p_operator_store uuid default null, p_period jsonb default '{}'::jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_filters text[];
begin
  if p_scope = 'operador/vencidas' and p_full_document is true and not (select private.operator_can('admin')) then
    raise exception 'export access required' using errcode = '42501';
  end if;
  if p_scope is distinct from 'operador/indicacoes' then
    return private.record_data_export_before_operator_cpf(p_scope, p_filters, p_row_count, p_full_document, p_operator_store, p_period);
  end if;
  if not (select private.is_operator()) or (p_full_document is true and not (select private.operator_can('credit'))) then
    raise exception 'export access required' using errcode = '42501';
  end if;
  if p_full_document is true and not (select private.recent_mfa(300)) then
    raise exception 'recent second factor required' using errcode = '28000';
  end if;
  if p_row_count is null or not (p_row_count between 0 and 50) or coalesce(cardinality(p_filters), 0) > 100 then
    raise exception 'invalid export metadata' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct key order by key), '{}') into v_filters from unnest(p_filters) key where key in ('filtro', 'pagina', 'cpf_completo');
  insert into public.audit_events(actor_id, event_type, details)
  values((select auth.uid()), 'data.exported', jsonb_build_object('scope', p_scope, 'filters', v_filters, 'row_count', p_row_count,
    'period', '{}'::jsonb, 'full_document', p_full_document is true));
  return true;
end;
$$;
revoke all on function public.record_data_export(text, text[], integer, boolean, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.record_data_export(text, text[], integer, boolean, uuid, jsonb) to authenticated;
notify pgrst, 'reload schema';
