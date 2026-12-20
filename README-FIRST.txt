VELORA MONTHLY WEBSITE — FINAL GITHUB SOURCE HANDOFF

CUSTOMER FLOW
TV pairing code or QR -> Stripe subscription Checkout -> signed Stripe webhook -> D1 payment/access record -> that TV polls and unlocks Plus. No customer account, GitHub sign-in, replacement-TV form or extra approval page. Only Plus is sold: $5 USD per month. No new one-time Theme Pack sales.

UPLOAD
Extract this ZIP. Upload its CONTENTS to the root of masterpopper/Velora-Website, replacing matching files. Include package.json, pnpm-lock.yaml and wrangler.jsonc. Your existing Cloudflare build command stays npx wrangler deploy. The complete backend is precompiled in worker/index.mjs; backend/ contains its editable source. This is Worker source for the existing velora-website project; do not create another Pages project or database. GitHub main auto-deploys; uploading changes the live purchase flow. This agent has not deployed anything.

ALREADY INCLUDED
Worker velora-website; existing DB binding DB -> velora-purchases-live, UUID ad8a4c75-97da-4104-aa1b-7778239f8d50.
Origin https://veloratv.app, live account acct_1UYWGWJF7LV4As9N.
New product prod_VqDI0kN3whxjsm; monthly price price_1UoWsJJF7LV4As9NLnLJk3cR.
Purchase flags are true in this final configuration. Checkout still fails closed if Stripe configuration or the exact $5 monthly price is invalid.
keep_vars=true preserves other existing dashboard variables. Existing encrypted secrets are reused; none are included here.

NO EXTRA PAIRING/SIGNING SETUP
The server automatically adds its v5 D1 tables and migration ledger without deleting or rewriting previous purchases. No manual migration command is needed for the normal first upload. SQL copies are included for inspection/backup.
Pairing derives short-lived codes from the TV's private bearer; no PAIRING_SECRET is required.
The server automatically generates the signed-access keypair and stores its private portion encrypted in D1 using the existing webhook secret. No manual signing-key generation or new signing secret is required. If you already configured a matching manual signing pair, it is reused instead. Keep the existing webhook secret stable; do not casually replace keys after launch.

EXISTING HOST REQUIREMENTS
The actual Worker must still have DB bound correctly and encrypted STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET in Production settings. These were not re-read or changed: Cloudflare required sign-in. If they are already correct, do not replace them. No publishable browser key is needed.
Your existing restricted Stripe key needs read access to Accounts, Prices, Subscriptions, Invoices, Invoice Payments, Payment Intents, Charges, Refunds and Disputes, and write access to Checkout Sessions and Billing Portal Sessions. Edit permissions on the existing key if needed; do not send keys in chat.
Stripe customer portal must be activated, with cancellation at period end and no product/price switching or discounts. This is a Stripe account setting, not an extra Cloudflare service.

WEBHOOK
Use the existing live destination https://veloratv.app/api/stripe/webhook. Snapshot event format; API2026-11-18.endive matches the pinned official SDK23.2.0. Keep its existing whsec secret for that same destination/account/mode. If its event selection is All events, no event-selection change is needed. Otherwise add the events in STRIPE-EVENTS.txt; monthly invoice/subscription events are required for renewals and cancellation updates. No new endpoint or separate Payment Link is needed.

BILLING MANAGEMENT
Manage subscription opens Stripe's customer portal. The original phone has a long-lived protected session. A fresh pairing code can reconnect a different browser, then Manage subscription opens the same TV's billing. An optional existing Stripe portal login link can be supplied as STRIPE_PORTAL_LOGIN_URL for email-based recovery, but is not required for the main flow. Billing changes happen in Stripe, not in an unsigned redirect.

ADMIN (PRIVATE; NOT REQUIRED FOR CUSTOMER PURCHASES)
URL https://veloratv.app/admin . The existing optional GitHub administrator login is separate from customers. If configured, open /api/auth/start, sign in as masterpopper, then open /admin. ADMIN_GITHUB_IDS=335154863 is included for that identity. Only allowlisted numeric IDs can sign in; there are no public customer sign-ups. Existing GITHUB_CLIENT_ID and encrypted GITHUB_CLIENT_SECRET are reused if present; callback is https://veloratv.app/api/auth/callback. Without these optional admin credentials, customer checkout still works, but the private admin dashboard remains inaccessible.
Search a device number to see access type/status, subscription status and paid-through timestamp. Complimentary grants/revocations require an audit reason and never create a Stripe charge or cancel billing. Revocation preserves independent lifetime/theme grants. Customer replacement-TV controls are removed as requested.

PREVIOUS BUYERS
Existing lifetime Plus/theme preferences in Android remain unchanged. Existing purchase tables and verified account-owned records remain intact. Old receipt URLs and signed one-time fulfillment events remain supported for previous orders; no new legacy checkout API is exposed. Keep the existing PLUS_DELIVERY_CODE/THEME_DELIVERY_CODE secrets if historical receipts use them. Shared legacy codes do not create new monthly online ownership.
Deactivate any separate old Stripe Payment Links if you no longer want new purchases through those links; uploading website files cannot deactivate Stripe-owned links. No Stripe settings were changed by the agent.

VERIFICATION
See CHECKS-PASSED.txt. Local implementation and checks are complete for this handoff. Real live Stripe acceptance and a physical-TV run were NOT performed. No actual card/payment data, keys or production records were used in local checks. Existing host secret values, live Stripe key permissions and actual price/portal configuration cannot be certified without their live environment.

ROLLBACK
Keep a backup of your previous GitHub revision. Pause new checkout by setting PURCHASES_ENABLED=false before a rollback. Do not delete v5 tables or restore an old DB over new payments. If monthly subscribers already exist, keep their webhook processing available; restoring an old one-time checkout handler alone would stop monthly fulfillment. Rolling back website files does not cancel Stripe subscriptions.
