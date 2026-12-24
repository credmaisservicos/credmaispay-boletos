CREATE OR REPLACE FUNCTION private.store_notice_channel_supported(p_kind text, p_channel text) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select coalesce((p_kind,p_channel) in (
    ('credit_approved','push'),('credit_rejected','push'),('credit_needs_information','push'),
    ('payout_completed','push'),('setup_block_warning','push'),('setup_block_warning','email'),('monthly_summary','email')
  ),false)
$$;
