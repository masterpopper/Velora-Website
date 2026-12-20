VELORA PAID-WEBHOOK DIAGNOSTICS + PASSWORD ADMIN + REGISTRATION UPDATE

Base: ba57945c5ece9988a2844ad72399972fa1d0e785
Upload only this folder's CONTENTS to the existing GitHub repository root, replacing the listed paths. IMPORTANT: worker/index.mjs is the actual compiled deployed entry point. Uploading backend source alone will not change the running Worker. No wrangler/config, Stripe product, price, webhook URL, grant criteria or customer checkout changes are needed for this patch.

OWNER SETUP (NO PASSWORD IN CHAT)
Cloudflare > Workers & Pages > actual velora-website Worker > Settings > Variables and Secrets > Production > Add > Secret: ADMIN_PASSWORD. Generate a fresh random password of at least24 characters using a password manager and store it ONLY there. Do not reuse a short password previously shared in chat. Do not put it in JavaScript, a URL, GitHub or this ZIP. No GitHub admin login is required by the new console. Without this secret admin access fails closed; customer checkout is independent of it.
After the updated Worker is deployed, https://veloratv.app/admin opens a password prompt. Search the TV device ID (AAAA-BBBB-CCCC-DDDD format). View current Plus status/type, paid-through date, subscription state and Theme Pack status. Grant/revoke complimentary Plus with an audit reason. Paid/lifetime/theme records and Stripe billing are not overwritten. Sessions last2 hours, are Secure/HttpOnly/SameSite=Strict, throttled, and checked server-side on every admin endpoint. Expiry, password replacement and sign-out invalidate access. CSRF protection applies to login and mutations.
New v5_admin_sessions table is additive and automatically initialized by the shipped schema loader. Do not manually rerun migrations.

EXISTING PAID CHECKOUT: NOT YET CONFIRMED FIXED
The actual generic503 cause was not reproduced from available evidence. This patch adds fixed-label logs only: {stage,error,type}. It never logs raw exception messages, payloads, headers, keys, IDs, buyer data or stack traces. Public generic503 responses, signature verification, idempotency and entitlement validation remain intact. No manual paid grant is inserted.
To capture the next retry, enable Worker Logs in Cloudflare Settings > Observability (the owner reported logs were previously off). A future delivery of the EXISTING event can then show the failing stage. No retry/replay was triggered by this agent and no further purchase is needed. Older failed requests cannot be reconstructed from newly enabled logs.
Two automatic attempts of the same event do not establish two payments. Snapshot API2026-10-28.endive passed local verification with current SDK2026-11-18.endive resource refetches; the version difference alone is not a confirmed cause. Do not change Stripe settings merely because the labels differ.

DEVICE REGISTRATION
POST /api/device/register, JSON {installation_id,package:'app.velora.tv'}, Authorization: Bearer <persisted64-lowercase-hex-client-token>. Response200 {device_id,device_number}. Same identity/credential retries return the same record; wrong bearer401 invalid_device; revoked credential401 device_revoked. No pairing code, grant, ownership update or Stripe request is created. Device rows are in v5_devices, column installation_id. Binding DB -> velora-purchases-live, historical UUID ad8a4c75-97da-4104-aa1b-7778239f8d50. Older table devices is not the new device registry.
Build112 does not register merely by displaying its local ID in Settings. The Android code must call this endpoint with its persisted bearer; this patch does not edit the APK. Existing /api/device/pair remains intact.

CHECKS
20 local automated tests pass, including password/CSRF/throttling/expiry, secret absence, signed paid event from older API version through actual handler, no buyer-data logging, registration retries/two-device uniqueness, grant preservation and original checkout/regression cases. Worker bundle dry-run passed. Local browser password login, device lookup, status/type, audited grant/revoke and sign-out passed with isolated fixtures; no live credentials were used.
No production settings, data, Stripe dashboard, API key, event replay or live purchase was accessed/changed for this patch. It is a diagnostic update for the incident, not proof that the existing paid order has now fulfilled.
