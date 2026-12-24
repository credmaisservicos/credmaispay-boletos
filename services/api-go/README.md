# Go API transition service

This service is the first migration slice. It currently exposes only `/health/live` and `/health/ready`; it is not wired into public traffic. Supabase Auth/MFA and all existing routes remain owned by Next.js until each route is migrated and verified.

`DATABASE_URL` is server-only. Readiness performs a bounded PostgreSQL ping. Set `LISTEN_ADDR` to the address required by the container network; default is `:8080`.

Toolchain: Go 1.27.5. Test with `go test ./...`. The next slice must establish a transaction-local, verified Auth/RLS context before user-scoped queries are added.
