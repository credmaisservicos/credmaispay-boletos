-- Postgres regular expressions allow at most 255 repetitions: express the length limits with length().
alter table public.customer_passkeys drop constraint customer_passkeys_credential_id_check;
alter table public.customer_passkeys add constraint customer_passkeys_credential_id_check
  check (credential_id ~ '^[A-Za-z0-9_-]+$' and length(credential_id) between 16 and 1024);
alter table public.webauthn_challenges drop constraint webauthn_challenges_challenge_check;
alter table public.webauthn_challenges add constraint webauthn_challenges_challenge_check
  check (challenge ~ '^[A-Za-z0-9_-]+$' and length(challenge) between 16 and 256);
