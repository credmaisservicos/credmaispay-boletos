CREATE OR REPLACE FUNCTION public.correct_open_boleto(p_kind text, p_id uuid, p_boleto_url text, p_digitable_line text, p_previous_url text, p_previous_line text, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_before jsonb; v_store uuid; v_app uuid; v_url text; v_line text;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 300 or p_boleto_url is null
    or p_boleto_url !~ '^https://[^[:space:]]+$' or length(p_boleto_url) > 2048
    or length(coalesce(p_digitable_line, '')) > 120 then raise exception 'invalid correction' using errcode = '22023'; end if;
  if p_kind = 'installment' then
    select to_jsonb(i), i.store_id, s.application_id, i.boleto_url, i.digitable_line into v_before, v_store, v_app, v_url, v_line
    from public.installments i join public.sales s on s.id = i.sale_id and s.store_id = i.store_id
    where i.id = p_id and i.status not in ('paid', 'cancelled') and i.agreement_id is null and s.status = 'active' for update of i, s;
  elsif p_kind = 'agreement' then
    select to_jsonb(i), i.store_id, s.application_id, i.boleto_url, i.digitable_line into v_before, v_store, v_app, v_url, v_line
    from public.agreement_installments i join public.agreements a on a.id = i.agreement_id and a.store_id = i.store_id
      join public.sales s on s.id = a.sale_id and s.store_id = a.store_id
    where i.id = p_id and i.status = 'open' and a.status = 'active' and s.status = 'active' for update of i, a, s;
  elsif p_kind = 'fee' then
    select to_jsonb(f), f.store_id, f.boleto_url, f.digitable_line into v_before, v_store, v_url, v_line
    from public.store_fees f where f.id = p_id and f.status = 'open' for update;
  else raise exception 'invalid kind' using errcode = '22023'; end if;
  if v_before is null or v_url is null or v_url is distinct from p_previous_url or v_line is distinct from nullif(trim(p_previous_line), '')
    or (v_url = p_boleto_url and v_line is not distinct from nullif(trim(p_digitable_line), '')) then raise exception 'record changed or not open' using errcode = '22023'; end if;
  if p_kind = 'installment' then
    update public.installments set boleto_url = p_boleto_url, digitable_line = nullif(trim(p_digitable_line), '') where id = p_id;
  elsif p_kind = 'agreement' then
    update public.agreement_installments set boleto_url = p_boleto_url, digitable_line = nullif(trim(p_digitable_line), '') where id = p_id;
  else
    update public.store_fees set boleto_url = p_boleto_url, digitable_line = nullif(trim(p_digitable_line), '') where id = p_id;
  end if;
  insert into public.audit_events(store_id, application_id, actor_id, event_type, details)
  values(v_store, v_app, (select auth.uid()), 'boleto.corrected', jsonb_build_object('kind', p_kind, 'id', p_id,
    'previous_url', v_url, 'previous_line', v_line, 'boleto_url', p_boleto_url, 'digitable_line', nullif(trim(p_digitable_line), ''),
    'reason', trim(p_reason), 'bank_cancelled', false));
end $_$;
