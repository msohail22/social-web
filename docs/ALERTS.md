# Initial SLO and alert definitions

These are launch candidates, not active Cloudflare alerts. Configure them against the deployed Worker and Analytics Engine data, then review alert volume before enabling paging.

| Signal | Initial threshold | Window | Response |
| --- | --- | --- | --- |
| API 5xx rate | Above 1% of requests | 15 minutes | Check Worker errors and request logs; follow the failed deploy or D1 runbook in `docs/OPERATIONS.md`. |
| Auth/feed read latency | p95 above 500 ms | 15 minutes | Check D1 query latency, KV cache failures and recent deployments. |
| Write API latency | p95 above 750 ms | 15 minutes | Check D1 writes, queue send failures and R2/Images operations. |
| Queue handler duration | p95 above 60 seconds | 15 minutes | Inspect per-job queue metrics, retry logs and the DLQ recovery section in `docs/OPERATIONS.md`. |
| Queue backlog | Oldest message age above 60 seconds | 15 minutes | Check consumer health and scaling in the Cloudflare Queues dashboard. |
| Queue failure count | Any sustained failure rate above 1% | 15 minutes | Group by queue and job type, then inspect trace IDs and failed target IDs. |

The availability target is 99.5% over a rolling 30-day window. Its error budget is 0.5% of that window (about 3 hours 36 minutes in a 30-day month). Repeated budget burn should pause non-critical releases until the affected path is stable.

Request metrics include method, route, status and duration. Queue metrics include queue, job type, outcome and duration; queue logs carry the originating request ID when a job came from an HTTP request. These signals support correlation but do not provide distributed traces across Cloudflare services.

Cloudflare account-specific alert resources and destinations are not represented in this repository. Before launch, create equivalent alert rules in the target account, select an on-call destination, test each notification, and document the owner and escalation schedule here. Do not treat this file as proof that alerts are active.
