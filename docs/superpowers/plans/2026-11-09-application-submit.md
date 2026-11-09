# Recoverable application submission

Scope: submitDraftApplication and isolated action regressions. Preserve native session, RLS, document contracts and the client flow. No database or provider changes.

Failure: mobile photos were copied before application ownership/status and document-group validation. Successful retries could fail when old session files were gone; read outages were reported as missing photos.

Steps:
1. Reproduce with the actual transpiled server action and mocked I/O.
2. Check application state and full document groups before privileged copies; distinguish read errors.
3. Review, run tests/lint/types and CI build, then deploy the exact commit with rollback and health checks.

Acceptance: submitted retries do no copying; unavailable targets and invalid groups never access admin storage; read outages offer retry; valid submissions still copy and invoke the same RPC; foreign paths stay rejected.

Limit: interrupted first submissions may still leave unreferenced copied files. Cleanup and cross-request copy idempotency are outside this patch; uncertain files are never deleted.