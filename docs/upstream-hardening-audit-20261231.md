# 2026-12-31 targeted upstream hardening

Base: mydss-dev/Rust-Xboard main 2a2535f003141f1c8b24dea3eb7620a9cb7397b2.
Source reviewed: EmmaForge/Rust-Xboard 76f47c58ab55f92ef1fa914d142d5c824fa17ed5
and release workflow 24538b33218d17396c1574194119bc18d8950934.

## Backported, retaining our API and payment settlement policy

- Query current sensitive authorization fields on cached identity reads;
  no Redis dependency for immediate role/ban enforcement.
- Reject internal IPv4 addresses hidden in IPv6 transition formats;
  pin the Telegram getBotInfo public DNS resolution before sending credentials.
  Keep the existing administrator-controlled private-base opt-in.
- EPay gateway base URL: reject query/fragment on save; normalize older
  stored URLs before appending /submit.php. Do not change HTTP/HTTPS policy.
- Alipay F2F requires a matching app_id in a verified callback.
- BTCPay refuses partially paid invoices marked settled; BTCPay and Coinbase
  require a declared currency. Legitimate callbacks with a different current
  channel currency still reach our snapshot reconciliation checks.
- Filter benchmark/fake-IP and reserved device addresses. Count changes are
  persisted immediately rather than discarded by the 10-second throttle;
  repeated nonzero identical counts remain throttled.

## Follow-up audit (not included in this batch)

1. Checkout idempotency: the existing /api/v1/user/order/checkout creates an
   attempt per invocation, and the browser only disables its button while
   its current mutation is pending. Retried requests and separate clients
   can still create multiple external payment sessions. Upstream adds an
   optional idempotency key but tags the attempt after its preparation
   transaction commits; parallel same-key requests may both call the gateway.
   Design an atomic durable reservation and replay policy, scoped by user,
   trade, channel and exact amount/currency. Preserve existing clients with
   no new key; do not change the current newest exact-attempt settlement
   policy or silently reinterpret old callback identifiers.
   Include PG concurrency tests and existing browser/native contracts.
2. Device snapshots: upstream adds generations, monotonic write versions,
   pending count flush and background work. Our changed-count fix does not
   prove complete correctness under overlapping snapshots/replicas or Redis
   stale refill. Reproduce concurrency before introducing versions/schema.
3. Outbound HTTP: Telegram is pinned in this batch. Other payment/SMTP
   clients still need a separate transport review; post-response validation
   alone cannot prevent a request already being sent. Preserve existing
   configured payment channels and explicit private development opt-ins.
4. Refund/chargeback entitlement reclaim: upstream introduces gateway refund
   events, new debt states and migrations; our existing reconciliation remains
   unchanged. Verify required gateways and business policy before adoption.
5. Theme custom_html removal and auth session lifetime changes can break
   existing config or clients. Confirm actual use and migration policy first.
6. The upstream release automation and unneeded features are not imported.

## Verification

Dedicated branch CI tests actual PostgreSQL for auth cache and device count,
existing billing regression, payment callbacks, config validation, and the
Telegram user HTTP route. This batch does not use live payment credentials,
production databases, or production deployments.
