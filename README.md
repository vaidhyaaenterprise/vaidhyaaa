# Vaidhyaa

Vaidhyaa is a text-first, voice-ready clinic receptionist platform.

## Monorepo layout

```text
apps/api          NestJS + Fastify API (modular monolith, /v1 prefix)
apps/web          Next.js + Tailwind web shell
packages/config   Zod environment validation
packages/shared   API envelopes, error codes, RBAC, adapter interfaces
packages/db       Drizzle client + schema baseline pointer
packages/test-utils
infra/sql         Production SQL migrations (canonical; sql/ is legacy copy)
```

Backend modules (stubs): `AuthModule`, `ClinicsModule`, `ClinicSetupModule`, `DoctorsModule`, `AppointmentModule`, `ConversationModule`, `KnowledgeModule`, `CallInboxModule`, `NotificationModule`, `AuditModule`, `JobsModule`.

## Stack

- Backend: NestJS + TypeScript + Fastify adapter
- Frontend: Next.js + TypeScript + Tailwind CSS
- Database: PostgreSQL
- ORM/migrations: Drizzle + SQL migrations (`infra/sql`)
- Validation: Zod shared schemas

## Supabase Deployment

All application instances must use the same Supabase PostgreSQL connection string. The backend does not replicate data between local databases; it writes directly to the database in `DATABASE_URL`. The shared API database client and migration runner also reject local database URLs outside test mode.

1. Copy `.env.example` to `.env` on the server.
2. Replace the Supabase placeholders in `DATABASE_URL` with the connection string copied from Supabase. For Vercel/serverless, select the **Transaction pooler** connection (port `6543`); do not use the session pooler on port `5432`. Keep the password in the server's secret manager or ignored `.env` file; never commit it.
3. Set `APP_ENV=qa`, `staging`, or `production`. These environments reject `localhost` and non-Supabase database URLs at startup.
4. Run `pnpm install` and `pnpm db:migrate` against the Supabase database.
5. Start the API and web applications. Every clone configured with the same `DATABASE_URL` will read and write the same Supabase data.

The web application also needs `apps/web/.env.local` with `API_BASE_URL` pointing to the running backend. In hosted environments, configure `API_BASE_URL` as a server-side environment variable (for example, `https://api.example.com`) and do not expose backend secrets to the browser. The web app sends browser requests through its same-origin `/api/backend` proxy, avoiding cross-origin and mixed-content failures. Knowledge Base refreshes through the authenticated clinic API while its tab is visible and when you return to the tab.

Portal sign-in stores the existing backend credential in host-only `HttpOnly` cookies with
`SameSite=Lax` and `Secure` on HTTPS. The web proxy uses it to authenticate requests to the API
and requires a same-origin browser request for cookie-authenticated writes. Existing browser
sessions can migrate after the backend validates the saved credential. Direct API clients
continue using the existing bearer authentication contract.

### API authorization

Portal APIs require the signed-in user's bearer token and existing role/clinic permissions. Server integrations now require a separate secret on **every** `/v1/api/tools/*` (including post-call `record-call`), `/v1/conversations/*`, `/v1/voice/calls/*`, and `/v1/health/infra` request. This applies to direct API URLs and URLs reached through the web proxy. New methods in these integration controllers inherit the same protection.

Generate a random token with `openssl rand -hex 32`, save it as **`INTEGRATION_API_TOKEN`** in the **API project's** server environment, and redeploy. Configure Sarvam tools and post-call/voice callbacks with `X-API-Key: <token>` or `Authorization: Bearer <token>`. Use HTTPS for deployed integrations. The token is separate from both Sarvam provider keys, must not be included in prompts/URLs/bodies, and must not be embedded in the public browser/mobile application. The proxy only forwards credentials supplied by the caller; it never authenticates an anonymous request using a server integration key. The optional local HTML console accepts a manually entered test token in memory, and the CLI reads `INTEGRATION_API_TOKEN` from its process environment.

Missing, malformed or incorrect credentials return HTTP 401 before business logic; a missing server token also fails closed in development. Vercel deployment validation requires **`INTEGRATION_API_TOKEN`**. **`INTEGRATION_API_SCOPES`** defaults to `tools:read,tools:write,health` on hosted deployments. Add `voice` or `conversations` only if your integration uses those APIs. `INTEGRATION_API_TOKEN_PREVIOUS` optionally accepts the old token during rotation: deploy both, update clients, then remove the previous token and redeploy to revoke it.

Login, registration, verification/password-reset entry points and basic `/v1/health` remain public by design. Cron jobs still require `CRON_SECRET`, and Evolution callbacks still require their own webhook secret. An integration token does not grant portal permissions or bypass user/clinic authorization. See [Sarvam configuration](docs/sarvam-tool-configuration.md#required-authorization-for-every-tool) for deployment and tool-header instructions.

### Vercel web deployment

Browser login is shared across tabs on the same Vaidhyaa origin. Login writes one atomic, versioned browser-session envelope containing the bearer token and selected account; a duplicated tab or a newly opened deep link copies that envelope into its tab storage and validates it through `/v1/me` before rendering protected content. Account changes and sign-out propagate to every open Vaidhyaa tab. Legacy standalone `localStorage` profiles cannot authenticate a session, credentials are never placed in URLs, and malformed or mismatched shared sessions fail closed. Reloads, SPA navigation and BFCache restores retain and revalidate the current session. API requests and authentication checks discard results from an earlier login and never substitute a local mock account after a failed identity check.

During an upgrade, a retained bearer token without a tab profile is verified through `/v1/me` before reconstructing the profile from the returned memberships. Token scope or an exact legacy account hint may disambiguate those verified memberships; an arbitrary first membership is never selected. A profile alone cannot sign in. A shared signed-out marker prevents a copied older tab from resurrecting a logged-out session.

Doctor navigation uses `/doctor` for Today, `/doctor/activity-log`, `/doctor/analytics`, `/doctor/patient-history`, and `/doctor/settings`. These are real routes: refresh, duplication, opening a link in another tab, and browser Back/Forward retain the selected section. An unauthenticated deep link preserves its destination through sign-in using a role-appropriate internal allowlist; Clinic Admin's home remains `/`.

The root Vercel project deploys the Next.js web application only. The Nest API must run at an HTTPS origin the web project can reach. `localhost` on Vercel is the isolated Vercel runtime.

1. Deploy `apps/api` as the separate NestJS Vercel project and expose its `/v1/health` endpoint over HTTPS. Set its `DATABASE_URL` to Supabase's Transaction pooler URL (port `6543`). The deployment validator rejects a Vercel build that still uses the session pooler.
2. In the Vercel web project, set the server-only `API_BASE_URL` to that API origin, without `/v1` (for example, `https://api.example.com`). Do not set `NEXT_PUBLIC_API_BASE_URL`.
3. Apply migration `052_password_login_ip_rate_limit.sql` before deploying the API. Generate a secret with `openssl rand -hex 32` and set the same server-only `PORTAL_LOGIN_PROXY_SECRET` on the web and API projects for that environment. For `develop_prem`, use the Preview environment and point the web project to the matching Preview API.
4. Ensure Vercel's Production Branch contains the current same-origin proxy, then redeploy after changing the environment variables. Vercel environment changes do not affect old deployments.
5. Verify the API directly, then verify `https://<web-domain>/api/backend/v1/health` before testing sign-in.

For a protected API Preview, create a dedicated automation credential in the **API project → Settings → Deployment Protection → Protection Bypass for Automation**. Set `API_VERCEL_AUTOMATION_SECRET` to that value as a server-only variable in the **web project’s** matching Preview environment, scoped to `develop_prem` if needed. Set `API_BASE_URL` to the API branch deployment’s HTTPS origin and redeploy the web Preview. The proxy sends the credential to Vaidhyaa API routes on that origin. [Vercel programmatic deployment access](https://vercel.com/docs/deployment-protection/automated-agent-access)

The web runtime log event `upstream_access_denied` records the upstream hostname, status, and whether the proxy sent its automation credential. It identifies deployment challenges separately from Vaidhyaa authentication errors.

Password sign-in allows 10 requests from each IP in a 60-second window. Other backend endpoints allow two requests per IP per one-second window for each HTTP method and route. Path parameters and query strings share the quota for their route. Both direct and proxied requests use the Postgres counters. A request over the limit receives HTTP `429` with `Retry-After` in seconds.

For upgrades, deploy the updated web proxy before the API so the API receives the visitor's IP on all portal requests when the new limit takes effect.

Use a separate Supabase/staging database for Vercel Preview deployments. If Preview must temporarily share the production project, it must still use the Transaction pooler URL; never configure Production and Preview with the session-pooler URL.

For production background jobs, use `QUEUE_MODE=bullmq`, provide `REDIS_URL`, and run `pnpm --filter @vaidya/api worker` as a separate persistent worker service. Run `pnpm db:migrate` as a release step rather than on every application startup.

Confirmed appointments stay confirmed for the entire appointment date in the clinic's timezone, even after their scheduled time has passed. Once that date has ended, `MARK_APPOINTMENT_NO_SHOWS` changes unvisited confirmed appointments to `no_show`, records a system event, and rejects their stale pending action requests atomically. Visited, cancelled, pending-confirmation and future appointments are excluded. The persistent worker checks every five minutes. Vercel schedules `GET /internal/jobs/appointment-no-shows` at 19:00 UTC (00:30 in India); configure the API's `CRON_SECRET` as for call retention. [Vercel Hobby cron execution can occur anywhere within its scheduled hour](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs#cron-jobs-accuracy); 19:00 UTC ensures this fallback cannot run before India midnight. Appointment list reads also reconcile overdue confirmations before returning data. An open Appointments page refreshes at the clinic-date rollover and displays these records under **No show**, including when filtering by date. Retry a failed run with `pnpm --filter @vaidya/api jobs:run appointment-no-shows`. Existing overdue confirmed appointments are included on the first run; no schema migration is required.

Call Inbox has a fixed rolling **30-day display window**, enforced by the API for every inbox source, including explicit date-range queries. Call logs and their transcripts are permanently deleted once older than **45 days** (call start time, falling back to creation time); linked appointments, patient records, callback requests, and emergency/action records are preserved. The existing object-storage adapter is invoked before deleting managed recording keys (provider-hosted media has its own retention). A daily `CLEANUP_EXPIRED_CALLS` job runs in the persistent BullMQ worker. For Vercel, `apps/api/vercel.json` schedules `GET /internal/jobs/call-retention` daily at 03:30 UTC; set a strong `CRON_SECRET` on the API so Vercel can authenticate it. Internal routes are excluded from the `/v1` prefix. Other hosts must schedule the same endpoint with `Authorization: Bearer <CRON_SECRET>` or run the persistent worker. Cleanup is not dependent on someone opening the inbox. Monitor scheduler/worker failures: storage/database failures or an unfinished serverless batch return an error, never a false success. Retry an unfinished run with `pnpm --filter @vaidya/api jobs:run call-retention` until it completes; BullMQ retries failed jobs automatically. Daily cleanup means deletion occurs on the first successful run after expiry. This change requires deployment and an active scheduler, but no new database migration. It does not delete existing production data merely by editing/building the code.

Clinic hours, doctor schedules, holidays and booking-rule changes save their configuration with a durable slot-reconciliation job in the existing `background_jobs` table. The web API proxy runs these jobs with Next.js `after()` after returning the save response. Slot generation and retirement do not delay Save; appointment-conflict validation still runs before accepting the change. Affected slots cannot be offered or booked until reconciliation completes.

For recovery after a serverless timeout or process restart, keep the persistent worker above running (it also polls slot-reconciliation jobs, with or without Redis), **or** configure a scheduler to call `GET /v1/internal/jobs/slot-reconciliation` on the API at least once per minute with `Authorization: Bearer <CRON_SECRET>`. Set `CRON_SECRET` on the API only; the endpoint rejects calls when it is unset. Scheduling frequency depends on your hosting plan. No new migration is required. Failed jobs retry up to five times with backoff; exhausted failures appear in platform job health and keep stale slots unavailable. After resolving the underlying failure, replay them with `pnpm --filter @vaidya/api jobs:run slot-reconciliation --retry-failed`. Normal recovery/draining can be run with `pnpm --filter @vaidya/api jobs:run slot-reconciliation`.

Booking-rule cutovers retain an earlier effective configuration and reconcile each version only within its own date range. Generation, retirement and capacity updates share one clinic-locked database transaction, so a failed attempt cannot commit half a replacement. Existing appointments and active holds are preserved. Booking rules polls a clinic/doctor-scoped status endpoint and shows updating or failed work; clinic administrators can use **Retry slot update** to requeue failed jobs and request a fresh clinic repair without resaving configuration. Availability requests return `SLOT_UPDATE_PENDING` or `SLOT_UPDATE_FAILED` instead of a misleading empty list while reconciliation blocks booking. The runner reports failed counts explicitly; `processed` is an attempt count, not a success count. Deploy both API and web changes before using the new status/retry controls. Already-failed production jobs are not replayed merely by deploying: use the scoped UI retry or the operator command after deployment.

Saving **All doctors** replaces the weekly schedules of every currently active doctor in that clinic, in one transaction, after validating every doctor’s appointments and clinic-hour coverage. It does not create a default for doctors added later. Select one doctor before editing to change only that doctor.

The Doctor Portal's **Settings** tab uses the same holiday, doctor schedule, and booking-rule records as Clinic setup. Doctors can edit their own weekly hours, slot duration/capacity, and individual holidays; appointment conflicts and safe booking-rule cutovers use the same validation as clinic administrators. Clinic-wide and shared holidays are visible but only clinic administrators can edit them. The API derives doctor ownership from the authenticated clinic membership, rejects requests for other doctors or unlinked profiles, and queues personal holiday updates only for that doctor. Slot update status is scoped to the doctor, while retries remain administrator-only. The sidebar shows the saved doctor qualification and read-only clinic address, with Logout at the bottom. Deploy both web and API changes; no migration is needed.

The Doctor Portal's **Activity Log**, below Today, shows the latest 30 activities by default, with inclusive clinic-local From/To dates, newest/oldest sorting, and pagination. Entries belong to the authenticated doctor and user within their clinic. Activity Log pages are read-only and do not offer manual activity creation. Appointment status/consultation saves and personal schedule, holiday, and booking-rule changes are recorded in their database transactions. The Activity Log records explicit sign-outs and saved changes. Restoring a session, refreshing, duplicating a tab, opening pages or details, searching patient history, and changing local queue/draft state do not create entries. Activity records do not copy examination notes, diagnoses, or passwords. Tracking starts after deployment; the existing appointment/clinical records retain their own policies.

The clinic administrator portal has **Activity Log** at `/activity-log`. It shows the latest 30 combined administrator and doctor activities for the authenticated clinic, including actor names. Administrators can filter by a doctor, clinic administrators only, and inclusive From/To dates; doctors continue to see only their own entries through their separate endpoint. This scope follows clinic membership: a clinic administrator cannot read another clinic’s logs, and platform/support access does not bypass this endpoint. Administrator bookings, appointment changes, consultation status, and personal schedule/holiday/booking-rule saves record their activity atomically. Other saved clinic, service, user/login, language, and knowledge changes are captured by the authenticated server interceptor. Both portals record explicit sign-outs. The API excludes historical sign-in entries before pagination and preserves the existing retention policy. The Activity Log ignores page navigation, call or patient-history views, searches, previews, and local consultation actions. The page is read-only and has no **Add activity** option. Previously saved manual entries retain their labels.

Apply the Activity Log migrations in `packages/db/migrations` with `pnpm db:migrate` before deploying the API and web changes. Migrations 025 and 026 create the unified append-only `portal_activity_logs` table. Migration 027 restricts recording to saved changes and supported auth events. The backend keeps 60 days of portal activity, and both portal roles can view the number of days included in the clinic's plan. The existing `CLEANUP_DOCTOR_ACTIVITY` job deletes expired entries in batches through the persistent BullMQ worker or Vercel's daily `GET /internal/jobs/doctor-activity-retention` cron at 03:45 UTC. On other hosts, schedule this endpoint with `Authorization: Bearer <CRON_SECRET>` or run the worker. Physical deletion occurs on the first successful cleanup after expiry. Retry an incomplete cleanup with `pnpm --filter @vaidya/api jobs:run activity-retention`.

### Clinic plan limits

Run [migration 055](packages/db/migrations/055_clinic_plan_limits.sql) in Supabase before deploying the API and web changes. Assign Basic, Pro or Custom in the platform admin subscription settings. Basic includes 2 doctor logins, 30 AI call minutes per day and 30 visible activity-log days. Pro includes 5 doctor logins, 60 minutes and 60 visible days. Custom values come from the clinic's subscription record. A custom activity window can be 1 to 60 days. Existing subscriptions receive these limits when a plan is assigned. A paused doctor login occupies a seat until it is revoked.

Apply [migration 056](packages/db/migrations/056_daily_sarvam_usage.sql) for the daily call count and usage refresh state. The API resolves the Sarvam agent app from the linked deployment, totals interaction durations for the clinic's local day, and saves the minutes and call count in `clinic_subscriptions.current_agent_minutes` and `current_agent_call_count`. The plan allowance is stored separately in `daily_agent_minutes_limit`.

Home reads the saved snapshot with the clinic's settings. Stale snapshots refresh in the background, and the existing notification scheduler and signed Sarvam call-completion webhook also refresh linked clinics. When the limit is reached, the portal disables the switch and the API pauses the deployment. At local midnight or after an upgrade gives the clinic more minutes, an administrator can enable the agent again.

The doctor appointment dashboard reads confirmed/visited appointments for its selected clinic-local calendar date and signed-in doctor. `GET /v1/clinics/:clinicId/appointments` accepts optional `date=YYYY-MM-DD` alongside its existing status filter; omitting the date retains the existing list behavior. Responses include nullable `patient_age`/`patient_gender` from the linked same-clinic patient and `has_history` from other clinical visits. The dashboard does not substitute sample patient demographics or medical notes. Working-hour labels use the saved weekday/effective doctor schedules within clinic hours, subtracting applicable full-day or partial holidays, and service labels come from active doctor-service mappings. These labels describe working hours, not free appointment slots. The dashboard refreshes on date changes, focus, and returning from doctor Settings.

Tests are the only supported local-database workflow. Set `NODE_ENV=test`/`APP_ENV=local` and use `TEST_DATABASE_URL` for the test Postgres container.

## Centralized logging (New Relic US)

Set **`NEW_RELIC_LICENSE_KEY`** as a **server-only** secret on both Vercel projects (API and web) and on any separate worker. Select Production, Preview and Development as appropriate, then redeploy. Never use a `NEXT_PUBLIC_` name or add this key to `next.config`'s `env` object. Missing configuration emits a server warning and keeps the application working with structured stdout logs. `LOG_LEVEL` controls `debug`, `info`, `warn`, or `error`; the default is `info`. `VERCEL_ENV` takes precedence over `NODE_ENV`, so previews are labelled `preview`.

The Node-only `@vaidya/logging` package is shared by Nest, the worker, database health diagnostics, and the Next server. Logs include `application_name=Vaidhyaa`, uppercase `level`, environment, service name, timestamp and a stable `log_id`. Request logs include request ID, route, method, status and duration; server failures add sanitized error fields and stack frames. Service names distinguish `vaidhyaa-backend`, `vaidhyaa-worker`, `vaidhyaa-web`, `vaidhyaa-browser` and `vaidhyaa-database`. Nest framework/module logs use the existing `AppLogger` wrapper. Startup, shutdown, HTTP failures, failed authorization/validation, jobs and provider diagnostics use the same pipeline. No SQL parameters, request/response bodies, auth headers, OTPs or raw conversational/audit payloads are intentionally collected.

The forwarder posts sanitized batches to the [New Relic US Log API](https://docs.newrelic.com/docs/logs/log-api/introduction-log-api/), authenticating with the server-side key in an HTTP header. Batches stay below the 1 MB API limit. Delivery has a 1.5-second request timeout, at most three attempts for transient failures, exponential backoff and a bounded flush budget. Vercel API requests attach delivery to the runtime request lifecycle; Next routes use [`after()`](https://nextjs.org/docs/app/api-reference/functions/after). Workers and CLI commands flush before shutdown. No idle timer or warm serverless instance is required.

Each sanitized application event is also written once to stdout. Exhausted retries or a full buffer emit an explicit delivery warning, while the original event remains in Vercel/runtime logs. This is a bounded, best-effort HTTP forwarder, not a durable queue: forced function termination and outages longer than its retry budget cannot guarantee remote delivery. For durable platform-managed export, configure a [Vercel Drain](https://vercel.com/docs/drains) with the appropriate retention/retry policy. Restrict its source to sanitized application events; unstructured framework/platform logs need their own redaction before export. Use only one New Relic forwarding path per event to avoid duplicate ingestion; do not add a second drain over events already sent by this forwarder without adjusting that configuration.

Browser JavaScript exceptions, unhandled promise rejections, render errors and terminal critical API failures send restricted metadata to the same-origin `/api/telemetry/browser` route. Only the server forwards those reports to New Relic. Raw error messages, user inputs, response bodies, cookies and authorization headers are excluded. Browser reports have client-side deduplication and rate limits. The ingestion route has its own per-instance limit of two reports per IP per second so it can receive reports during backend outages. It also checks origin, type, and body size. Full New Relic Browser performance and session monitoring requires separate Browser account and application settings.

After building, run the safe verification command from a trusted environment with the server key configured:

```bash
pnpm logs:verify
```

It sends one INFO, WARN and ERROR event with a shared `verification_run_id`, verifies the ingestion HTTP acknowledgement, and prints that ID without printing the key. In New Relic, run:

```sql
SELECT * FROM Log
WHERE application_name = 'Vaidhyaa'
  AND verification_run_id = '<printed verification_run_id>'
SINCE 30 minutes ago
```

Check all three levels and the ERROR's `error_name`, `error_message` and `stack_trace`. Then open the deployed portal, make an API request, and search its `x-request-id` in `request_id` across web/backend logs. Filter by `environment`, `service_name`, `endpoint` and `error_name` as needed. A successful POST acknowledges acceptance; account-side query results and deployed request logs must still be checked after deployment. Unit tests mock ingestion to verify redaction, retries, timeouts, missing configuration, concurrent request contexts, and browser-report restrictions without using a real license key.

## Verification and password-reset email

Email delivery selects the Brevo transactional HTTP API when `BREVO_API_KEY` is configured, then a complete SMTP configuration, then Resend. Provider selection happens at startup. Brevo uses the existing `EMAIL_PROVIDER_TIMEOUT_MS` setting (default 10 seconds).

Configure these server-only variables on the **API Vercel project**, for each deployment environment that sends email:

```dotenv
BREVO_API_KEY=<your-brevo-api-key>
EMAIL_FROM="Vaidhyaa <noreply@your-verified-domain.com>"
EMAIL_PROVIDER_TIMEOUT_MS=10000
```

The existing case-sensitive Vercel variable **`Brevo_apikey`** is supported as an alias for `BREVO_API_KEY`. A nonblank canonical `BREVO_API_KEY` takes precedence when both exist; blank values are treated as unset. Keep credentials in Vercel's environment settings or ignored local `.env` files. Redeploy the API after changing its environment variables; existing deployments retain their previous configuration. Keep these variables on the server and never add a `NEXT_PUBLIC_` prefix.

Use a Brevo **API key** for HTTP delivery. Brevo SMTP uses its own SMTP key in `SMTP_PASS`; the two credentials are separate. Register and verify the address in `EMAIL_FROM` with Brevo and authenticate its sending domain before production use. Replace example addresses with the actual verified sender; the local `noreply@vaidya.local` fallback cannot deliver production email. See Brevo's [transactional email setup](https://developers.brevo.com/docs/send-a-transactional-email), [sender/domain verification](https://developers.brevo.com/docs/getting-started-with-senders-and-domains), and [SMTP credential documentation](https://developers.brevo.com/docs/smtp-integration).

If email fails, inspect the response's `error.details.reason` and the API log for its request ID. Email failures distinguish missing provider/sender configuration, rejected credentials or sender, rate limits, and uncertain delivery such as timeouts. Only fixed messages and allowlisted diagnostic fields reach the browser; credentials, verification codes, recipient addresses, and raw provider responses are excluded. Configuration, authentication, sender, and request rejections invalidate the unsent code so the caller can retry after correcting the cause. Provider rate limits retain the resend cooldown to avoid repeated requests while sending is throttled. When delivery is uncertain, the code and cooldown remain valid because the email may still arrive.

Email verification continues through Brevo. Password-reset codes also use WhatsApp when enabled and a phone is saved.

User management additionally emails all active clinic administrators with a valid saved email in the same clinic when a login is created, login details/credentials are changed, or a doctor's access is paused. Messages identify the clinic, account, action, actor, time, and changed field names; passwords, password hashes, salts, OTPs, and phone values are excluded. Events are saved to the existing notification outbox after the user change commits, then sent through the configured email provider. Failed or unchanged edits and repeated pauses do not create emails. Email failures do not undo a saved change. These emails require no additional migration beyond the existing email outbox schema. Clinic-profile, schedule, holiday, and other settings edits remain outside this targeted email feature; WhatsApp follows its separate matrix below.

## Sarvam AI voice agent deployment

Apply `packages/db/migrations/034_sarvam_agent_deployments.sql` before deploying this integration. Configure these case-sensitive, server-only variables on the API project and redeploy:

```dotenv
sarvam_org_id=<organization-id>
sarvam_workspace_id=<workspace-id>
sarvam_api_key=<app-authoring-api-key>
sarvam_app_id=<app-id>
sarvam_app_version=22
```

The lowercase `sarvam_api_key` is the **app-authoring credential**. It is independent of the existing uppercase `SARVAM_API_KEY` used for model/STT/TTS requests. Setting one does not substitute for the other. Optional `sarvam_connection_id` overrides the shared connection; by default the integration uses the supplied `5bc23980-75-29d4b79e-28de` connection for all clinics. No client-side environment variables are needed.

In **Settings → Agent settings**, save **Active** to create the clinic's first deployment with `POST /api/app-authoring/v1/orgs/{org}/workspaces/{workspace}/deployments`. The clinic name and `clinics.primary_phone` supply its name and inbound number; phones are normalized to E.164. Sarvam deployment names use supported characters, retain the phone suffix, and fit the provider's 50-character limit. Inbound hours are `00:00:00–23:59:59`, all seven days, in the clinic timezone (normally `Asia/Kolkata`). The description is `Inbound support line`.

The returned deployment ID is saved in the backend-only `clinic_agent_deployments` table. Later **Inactive** saves use `PUT .../deployments/{stored-id}/status` with `{"action":"pause"}`; later activations use `{"action":"resume"}` and reuse the same ID. Pause/resume require only organization, workspace and authoring key; they do not recreate the app or require creation-only app/version/connection settings. Saving an unchanged toggle or changing language alone does not contact Sarvam. Turning off a clinic with no managed deployment does not create one.

The existing clinic-readiness validation still runs before activation. The API publishes the new Active/Inactive setting only after Sarvam confirms the requested state. Short database transactions and token-guarded operation leases serialize changes without holding a database connection during HTTP requests. Provider calls time out after ten seconds and are never automatically repeated. Concurrent saves receive a conflict instead of creating another deployment. A definitive rejection can be corrected and retried; a successful provider response with a failed local save retains the known ID for recovery.

If creation times out or its response cannot be verified, its result is uncertain: the code blocks another create until the existing deployment is checked in Sarvam. Known deployment IDs remain available for pause/resume reconciliation. Credentials and full provider responses (including `created_by`/`updated_by`, which may contain keys) are never stored or exposed. Current API failures show only fixed, allowlisted diagnostics.

The Home dashboard's **AI Voice Agent** switch reads the current saved status and uses the same activation API as Settings. It shows progress and errors and updates only after the API acknowledges the change. Successful changes synchronize the status controls within the current tab. Agent settings do not display or submit a staff contact number, and Sarvam activation does not require one. Other clinic-readiness prerequisites remain enforced.

Inspect deployment state with a read-only query:

```sql
SELECT clinic_id, deployment_id, state, last_error_code, updated_at
FROM public.clinic_agent_deployments
ORDER BY updated_at DESC;
```

Existing manually created deployments are not discovered automatically. Name, phone, app ID and app version configure new deployments; pause/resume continues using the saved identity rather than replacing an existing deployment when those values change. See Sarvam's [create-deployment](https://docs.sarvam.ai/voice-agents/api/deployments/create) and [status-update](https://docs.sarvam.ai/voice-agents/api/deployments/update-status) API references.

## WhatsApp notifications (Evolution API 2.3.8)

Apply `packages/db/migrations/029_whatsapp_notifications.sql` before deploying the API. It preserves notification history and adds delivery leases/receipts, opt-in preferences, announcement audiences, and user-bound OTP purposes. Keep these variables on the API/worker only:

```dotenv
EVOLUTION_ENABLED=true
EVOLUTION_API_URL=https://evolution.example.com
EVOLUTION_API_KEY=<server-api-key>
EVOLUTION_INSTANCE=vaidhyaa
WHATSAPP_DEFAULT_COUNTRY_CODE=91
EVOLUTION_TIMEOUT_MS=10000
EVOLUTION_WEBHOOK_SECRET=<separate-random-secret-at-least-16-characters>
CRON_SECRET=<random-scheduler-secret>
```

Use the Evolution server’s HTTPS base URL for hosted APIs and workers. After updating `EVOLUTION_API_URL` in Vercel, redeploy the API in the affected environment.

To enable a fallback sender for Settings → WhatsApp number verification, configure
`EVOLUTION_PHONE_VERIFICATION_FALLBACK_API_URL`, `EVOLUTION_PHONE_VERIFICATION_FALLBACK_API_KEY`,
and `EVOLUTION_PHONE_VERIFICATION_FALLBACK_INSTANCE` together on the API. Use a separate connected
Evolution instance. Retries and fallback reuse the same verification code and are limited to
failures where the sender can determine that WhatsApp did not accept the message.

The connected instance sends text through `POST /message/sendText/{instance}` with the `apikey` header. The only supported notifications are:

| Trigger                                    | Recipients                                     | Details                                                                  |
| ------------------------------------------ | ---------------------------------------------- | ------------------------------------------------------------------------ |
| Login, phone verification, password reset  | User                                           | OTP; existing email verification remains enabled                         |
| Booking created                            | Patient, assigned doctor, active clinic admins | Doctor, date/time, clinic and location; admin gets patient/doctor summary |
| Appointment actually rescheduled/cancelled | Patient, assigned doctor, active clinic admins | Updated booking details                                                 |
| Appointment reminder                       | Patient                                        | Within 3 hours of the start, plus a day-before reminder for appointments booked more than 24 hours ahead |
| Daily digest, 08:00 IST                    | Active clinic admins                           | Previous IST day's bookings/cancellations, pending approvals, revenue    |

There is no payment ledger, so digest revenue reads **Not recorded**. Patients receive their own appointment notifications. Reads, settings edits, and temporary queue skips do not send extra WhatsApp messages. Missing/invalid recipient numbers are skipped; there are no invented destinations. Admins and doctors can update their notification number after WhatsApp OTP verification. The admin number control is included in appointment notification settings. WhatsApp app-update announcements and opt-ins are disabled; previously queued announcements are cancelled rather than delivered. Existing appointment notifications, OTPs, reminders, and digests continue through their current policies.

Call `GET /internal/jobs/notifications` every 15 minutes with `Authorization: Bearer <CRON_SECRET>`, or start the built API worker (`pnpm --filter @vaidya/api worker`) with the same database and provider environment. The worker scans schedules every minute and recovers persisted delivery jobs every five seconds. Confirmed appointments are eligible for the three-hour reminder on the first check within three hours of their start. A day-before reminder is eligible from 24 hours to 23 hours 30 minutes before the start, provided the appointment was created more than 24 hours ahead. The outbox keeps one reminder per lead time and appointment schedule across concurrent runs. A rescheduled appointment becomes eligible for its new time.

The Vercel cron runs at `02:30 UTC` (08:00 IST) as a daily fallback for digests and recovery. Use the worker or an external timer to check for reminders throughout the day on Vercel Hobby. [Vercel cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing)

On Vercel Hobby with Supabase, deploy the API and save its URL and cron secret in **Supabase Vault**.

| Vault secret | Value |
| --- | --- |
| `vaidhyaa_notification_api_base_url` | The HTTPS origin of the deployed API. |
| `vaidhyaa_notification_cron_secret` | The same value as `CRON_SECRET` in the API project on Vercel. |

Run [the notification cron SQL](infra/notification-scheduler/supabase.sql) in the deployment database's SQL Editor. It enables `vaidhyaa-notifications` on `*/15 * * * *` and reads the credentials at runtime. Open the job's **History** in Supabase Cron and check for successful runs 15 minutes apart. An HTTP failure or disabled WhatsApp scheduling appears as a failed run. [Supabase Cron](https://supabase.com/docs/guides/cron/quickstart#inspecting-job-runs) · [Supabase Vault](https://supabase.com/docs/guides/database/vault)

For a Linux scheduler, install `scripts/run-notification-scheduler.mjs` at `/opt/vaidhyaa/run-notification-scheduler.mjs`, copy the service and 15-minute timer from `infra/notification-scheduler/` to `/etc/systemd/system/`, and create a root-readable `/etc/vaidhyaa-notifications.env` containing `NOTIFICATION_API_BASE_URL=https://your-api-deployment` and `CRON_SECRET` matching the API. Use the API origin, or include `/api/backend` when using the web proxy. Enable with `systemctl daemon-reload` and `systemctl enable --now vaidhyaa-notifications.timer`. If you already installed the minute timer, replace its file, reload systemd, and run `systemctl restart vaidhyaa-notifications.timer`.

Point the external scheduler at the API serving the portal. The runner logs the target hostname and queue counts. The scheduler response reports `reminderLeadHours: 3` and `dayBeforeReminderLeadHours: 24`.

Configure the Evolution instance webhook for `MESSAGES_UPDATE`, `webhookByEvents=false`, callback `https://your-api-deployment/v1/webhooks/evolution`, and header `x-evolution-webhook-secret` matching `EVOLUTION_WEBHOOK_SECRET`. Without a separate webhook secret the API key is accepted as the configured fallback. The callback checks the instance and stores only message ID/status; it sends no automatic replies.

Outbox `sent` means the provider accepted the message; delivered/read receipts are tracked separately. Timeouts, ambiguous provider failures, and abandoned WhatsApp leases become `uncertain` and are **not automatically resent**, because Evolution cannot guarantee an idempotent resend. Inspect the provider before resolving an uncertain delivery. Definite rejections remain safely retryable. OTPs are generated in memory, stored only as hashes, and never placed in the notification outbox. Live delivery still requires the instance to be connected and recipients to have WhatsApp.

## Quick start

```bash
cp .env.example .env
pnpm install
pnpm db:migrate
pnpm build
pnpm dev
```

- API: http://localhost:3000/v1/health
- Conversation test console: http://localhost:3000/v1/dev/conversation-console
- Web: http://localhost:3001

## Commands

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm dev:api
pnpm dev:web
pnpm conversation:console
```

## API conventions

- All routes are under `/v1`
- Success: `{ "data": {...}, "meta": { "request_id": "req_...", "debug": null } }`
- Error: `{ "error": { "code", "message", "details", "request_id" } }`

Patient History supports `GET /v1/clinics/:clinicId/patients/history` with optional `phone`, `name`, `age`, and `date=YYYY-MM-DD` filters; at least one is required. Date can be used alone or combined with the other fields. It selects patients with appointments on that clinic-local calendar day in any status, without duplicating patients or limiting the day to 50 patients. Opening a patient still shows their complete history across all dates.

Clinic admins can correct an appointment's status from the Patient History popup with `PATCH /v1/clinics/:clinicId/appointments/:appointmentId/status`. The request accepts only `{ "status": "confirmed" | "cancelled" | "no_show" | "visited" }`; dates, patient details, and clinical notes cannot be edited through this endpoint. Linked appointment/visit history rows display the same current appointment status. This correction does not create or delete clinical visits. Restoring a future appointment to confirmed rechecks the original slot under a lock and rejects full or unavailable slots. An explicit confirmed correction made after the appointment day is preserved by no-show reconciliation; rescheduling invalidates that historical exception. Ordinary confirmations made before the end of the appointment day still expire normally.

## Milestones

Build milestone by milestone from `/prompts` and `/docs`. C00 + C00.1 bootstrap the foundation only — no business flows yet.

## Documents

See `/docs`, `/prompts`, and `/infra/sql`.
