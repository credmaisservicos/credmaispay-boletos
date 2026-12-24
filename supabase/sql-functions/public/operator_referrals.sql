CREATE OR REPLACE FUNCTION public.operator_referrals(p_status text, p_page integer) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
