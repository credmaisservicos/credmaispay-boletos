-- Keep a request-for-information decision and its requested document list in one transaction.
drop function public.review_application(uuid, text, text, bigint, bigint, integer, integer, date);

create function public.review_application(
  p_application_id uuid,
  p_action text,
  p_reason text,
  p_approved_sale_amount_cents bigint,
  p_approved_entry_cents bigint,
  p_approved_installment_count integer,
  p_approved_addon_rate_bps integer,
  p_valid_until date,
  p_requested_documents text[] default '{}'
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_assignee uuid;
begin
  if not (select private.operator_can('credit')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_action = 'needs_information' and cardinality(coalesce(p_requested_documents, '{}')) = 0 then
    raise exception 'requested documents required' using errcode = '22023';
  end if;

  select user_id into v_assignee from public.application_assignments where application_id = p_application_id;
  if v_assignee is not null and v_assignee <> (select auth.uid()) and not (select private.operator_can('settings')) then
    raise exception 'assigned to another operator' using errcode = '42501';
  end if;

  perform private.apply_decision(
    p_application_id, p_action, p_reason, p_approved_sale_amount_cents, p_approved_entry_cents,
    p_approved_installment_count, p_approved_addon_rate_bps, p_valid_until, (select auth.uid()), false
  );
  if p_action = 'needs_information' then
    perform public.set_requested_documents(p_application_id, p_requested_documents);
  end if;
end $$;

revoke all on function public.review_application(uuid, text, text, bigint, bigint, integer, integer, date, text[]) from public, anon;
grant execute on function public.review_application(uuid, text, text, bigint, bigint, integer, integer, date, text[]) to authenticated;
-- The document list is writable only as part of the decision transaction.
revoke all on function public.set_requested_documents(uuid, text[]) from public, anon, authenticated;
