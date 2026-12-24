CREATE OR REPLACE FUNCTION private.staff_state_after_account_status(p_user_id uuid, p_state text, p_active boolean) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case
    when p_state in ('removed', 'removed_suspended')
      then case when p_active then 'removed' else 'removed_suspended' end
    when p_state in ('pending', 'pending_suspended') then case
      when not p_active then 'pending_suspended'
      when not exists (select 1 from auth.users u where u.id = p_user_id
        and u.email_confirmed_at is not null and u.last_sign_in_at is not null) then 'pending'
    end
  end
$$;
