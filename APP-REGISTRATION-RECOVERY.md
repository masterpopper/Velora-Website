# Registration and reinstall recovery

Production origin: https://veloratv.app. No deployment performed. Compiled entry: worker/index.mjs. Existing admin and /manage changes included; previous webhook implementation unchanged, without diagnostics.

## Android
Persist a cryptographically random 32-byte secret as 64 lowercase hex before the FIRST request. Send it as Authorization: Bearer on every registration/poll/pair/status/entitlement request. Never put it in a URL. Server stores only its SHA-256 hash.

POST /api/device/register Content-Type: application/json
Body {"package":"app.velora.tv","device_hint":"64 lowercase hex or null"}.
Only for an already registered OLD install migrating with its existing credential, include installation_id with its existing XXXX-XXXX-XXXX-XXXX number. A supplied installation_id never creates a new registration or grants ownership. Do not send it for new installs or recovery polling.

200 registered: {"status":"registered","device_id":"UUID","device_number":"XXXX-XXXX-XXXX-XXXX"}.
The server generates the public number with 80 random bits and D1 UNIQUE constraints. Persist device_number as the installation_id used by existing /api/device/pair. Same bearer retries return the same UUID and number, including a lost first response. Different devices receive distinct IDs. Null hint has no reinstall recognition.

200 recovery_required: {"status":"recovery_required","device_number":"XXXX-XXXX-XXXX-XXXX","recovery_code":"32 lowercase hex","manual_code":"8 digit string preserving leading zeros","expires_in":600}.
Hint is a SHA-256 of the app-scoped Android ID plus namespace supplied by Android; backend hashes it again. It locates a record only: no access or credential change results from knowing it. A known hint with a new secret requires approval. Recovery codes expire after 10 minutes, are single-use and are stored only as hashes. Repeating register with the same new secret and hint returns the same current codes, with remaining TTL. After expiry a retry creates fresh codes.

Show QR https://veloratv.app/restore?pair=<recovery_code> and manual URL https://veloratv.app/restore. The phone must use the browser originally connected to that EXACT TV (its existing Secure HttpOnly phone session), or contact verified support/admin. Merely knowing the TV number or code cannot approve recovery. Phone first checks the target and explicitly confirms approval. No GitHub login or extra public account system.

While recovery is pending repeat POST /api/device/register with the SAME new secret and hint, no installation_id, every 5 seconds with jitter. After approval it returns registered with the same UUID and number. Until approval, new secret cannot read device status/entitlements. Approval atomically replaces only the credential on the original device, invalidates old pairing codes and writes an audit record. Grants, lifetime/theme purchases, checkout associations and original phone authorization are retained. Old TV bearer becomes invalid immediately.

Then existing POST /api/device/pair uses {package:'app.velora.tv',installation_id:device_number}; status and entitlements continue unchanged. /manage is available, including /manage?pair=<fresh ordinary TV pairing code>. Ordinary pairing codes and recovery codes are separate and not interchangeable.

## Phone and admin
POST /api/restore/context {recovery_code}: original-phone cookie, same-origin, returns {device_number,expires_at}.
POST /api/restore/approve {recovery_code,reason}: same original-phone authorization, explicit confirmation. Returns {status:'registered',device_number}.
POST /api/admin/recovery/approve {recovery_code,device_number,reason}: password-admin session, same-origin. The code must match the searched TV number. Admin verifies ownership before approval. Requires audit reason (5..500 chars). Controls are in /admin after TV lookup.

Errors: 400 malformed input; 401 invalid old credential/device_revoked or missing original-phone/admin authorization; 403 cross-origin/wrong original phone; 409 device_hint_conflict, recovery_superseded, recovery_used_or_expired, recovery_device_mismatch; 429 rate_limited; 503 service unavailable. Do not create a new client secret on transient failure. Retry network/503 with exponential backoff, cap 30 seconds; on 429 wait at least 60 seconds. On expired/superseded recovery refresh register and display its resulting state. A different initial bearer cannot migrate an old installation_id (401).

Limits: register 45 requests/minute per credential hash and 120/minute per IP. Recovery context/approval 15 per 10 minutes per IP. Do not poll recovery approval endpoints; TV polls register. Admin login has its separate existing throttle/session protections.

## Deployment
Upload contents to existing repository root through the existing Worker pipeline. Preserve DB, Stripe settings and ADMIN_PASSWORD. Additive migration 0012_registration_recovery.sql creates only hint/recovery tables; the existing automatic schema loader applies it. No new secret required. No remote migration or Stripe changes performed. App must implement this registration/recovery contract to use automatic stable-ID recovery; existing signed build 112 is not claimed to implement it.
