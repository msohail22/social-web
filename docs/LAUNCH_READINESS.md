# Sprint 11 launch readiness

This checklist records the repository checks completed on `sprint-11-launch-readiness` and the release checks that need the owner's Cloudflare account and production resources.

## Completed in source

- **Session security:** auth uses an HTTP-only, SameSite=Lax, seven-day session cookie; HTTPS requests set Secure. A regression test now asserts all cookie attributes.
- **Authorization:** private API groups use `requireAuth`; moderation and analytics enforce admin checks. API tests cover anonymous requests, forged cookies and non-admin denial.
- **Origin protection:** cross-origin write requests are rejected; API tests cover hostile Origin headers.
- **Sensitive mutations:** fixed-window per-category limits cover auth, post, comment, like, follow, report, media and message. A 429 includes a positive `Retry-After` value; tests cover the post limit.
- **Logging:** request telemetry excludes cookies, authorization headers, bodies and query strings.
- **Recovery tooling:** D1 row export/import scripts and manifests exist. The restore script requires a newly provisioned empty database and an explicit typed confirmation. `search_documents` restores FTS5 by trigger.
- **Runbooks:** deployment, queue, D1 repair, moderation, security, backup caveats and accessibility procedures are in `docs/OPERATIONS.md` and `docs/TESTING.md`.

## Account-bound release gates

Wrangler reported `Not logged in` during this sprint. No remote resource was changed. Complete these steps after the owner runs `bunx wrangler login` in the deployment environment:

1. Provision and deploy Workers, D1, KV, R2, Queues, Images and Durable Objects with `scripts/deploy-cloudflare.ps1`.
2. Confirm production `ALLOWED_ORIGINS`, secrets, environment bindings and route-specific `RATE_LIMITS` in the intended account. Existing defaults are code defaults; they have not been tuned against production traffic.
3. Run the post-deploy checks in `docs/OPERATIONS.md` for auth, media thumbnails, Queue retries/DLQ, Cron, Durable Object realtime and Analytics Engine.
4. Create a D1 logical backup and separately export R2 media objects. Restore both to isolated resources and verify row counts, FTS search, media reads and application flows. The checked-in D1 restore script does not restore R2 and has not had a remote rehearsal.
5. Review auth/session, authorization, rate-limit and origin findings against live configuration. Complete a human accessibility review and representative sustained load test before production traffic.
6. Configure alert destinations and Cloudflare alert rules from `docs/ALERTS.md`; thresholds in that file are suggestions, not active account rules.

## Evidence and boundary

Local evidence: API tests, typecheck, web lint/build, browser E2E, automated WCAG 2.1 A/AA checks and a small authenticated feed/post smoke. These checks establish source behavior only. They do not prove account configuration, live Cloudflare service behavior, backup completeness, production capacity or a security sign-off.
