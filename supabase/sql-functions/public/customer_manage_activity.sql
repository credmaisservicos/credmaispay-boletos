CREATE OR REPLACE FUNCTION public.customer_manage_activity(p_token text, p_key text, p_action text, p_event_at timestamp with time zone) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_cpf text:=private.customer_session_cpf(p_token); v_id uuid; v_exists boolean:=false; v_event_at timestamptz;
begin
  if v_cpf is null then return 'invalid_session'; end if;
  if p_action is null or p_action not in('read','unread','archive','restore') or coalesce(p_key,'') !~ '^[ckprna]-[0-9a-f-]{36}(-[0-9]{1,3})?$' or (left(p_key,2)<>'p-' and length(p_key)<>38) then return 'invalid'; end if;
  begin v_id:=substring(p_key from 3 for 36)::uuid; exception when invalid_text_representation then return 'invalid'; end;
  if left(p_key,2) in('c-','k-','p-') then
    select exists(select 1 from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id where s.id=v_id and c.cpf=v_cpf) into v_exists;
    if left(p_key,2)='p-' and (p_key !~ '^p-[0-9a-f-]{36}-[0-9]{1,3}$' or not exists(select 1 from public.installments where sale_id=v_id and installment_number=substring(p_key from 40)::integer and paid_at is not null)) then return 'not_found'; end if;
    if left(p_key,2)='c-' then select created_at into v_event_at from public.sales where id=v_id;
    elsif left(p_key,2)='k-' then select accepted_at into v_event_at from public.sale_contracts where sale_id=v_id;
    else select paid_at into v_event_at from public.installments where sale_id=v_id and installment_number=substring(p_key from 40)::integer; end if;
  elsif left(p_key,2)='r-' then
    select responded_at into v_event_at from public.customer_requests where id=v_id and cpf=v_cpf;
    v_exists:=found;
  elsif left(p_key,2)='n-' then
    select created_at into v_event_at from public.customer_notices where id=v_id and cpf=v_cpf;
    v_exists:=found;
  elsif left(p_key,2)='a-' then
    select visible_from into v_event_at from public.customer_announcements where id=v_id and visible_from<=now() and (visible_until is null or visible_until>now());
    v_exists:=found;
  end if;
  if not v_exists or v_event_at is null then return 'not_found'; end if;
  if p_event_at is null or p_event_at is distinct from v_event_at then return 'stale'; end if;
  insert into public.customer_activity_preferences(cpf,event_key,event_at,read_at,archived_at)
  values(v_cpf,p_key,v_event_at,case when p_action='read' then now() end,case when p_action='archive' then now() end)
  on conflict(cpf,event_key) do update set
    read_at=case when p_action='read' then now() when p_action='unread' or customer_activity_preferences.event_at is distinct from excluded.event_at then null else customer_activity_preferences.read_at end,
    archived_at=case when p_action='archive' then now() when p_action='restore' or customer_activity_preferences.event_at is distinct from excluded.event_at then null else customer_activity_preferences.archived_at end,
    event_at=excluded.event_at;
  return 'ok';
end $_$;
