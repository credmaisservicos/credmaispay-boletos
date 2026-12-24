CREATE OR REPLACE FUNCTION private.queue_referral_notice() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.status in ('qualificada', 'recompensada') and new.status is distinct from old.status then
    insert into public.customer_notices (cpf, kind, details)
    values (new.referrer_cpf, case when new.status = 'qualificada' then 'referral_qualified' else 'referral_rewarded' end,
      jsonb_build_object('first_name', left(coalesce(nullif(split_part(trim((select p.full_name from public.pre_applications p where p.id = new.pre_application_id)), ' ', 1), ''), 'Seu amigo'), 60)));
  end if;
  return new;
end; $$;
