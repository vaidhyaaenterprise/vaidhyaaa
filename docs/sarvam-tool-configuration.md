# Sarvam setup: saved variables only

Use [sarvam-system-instructions.txt](sarvam-system-instructions.txt) as the full replacement prompt. It maps the problem using the user's fixed symptom table, validates `service_key` with `recommend_service`, and reads saved scalar variables only. Do not enable or call the separate `list_clinic_services` tool for this prompt. The existing endpoint remains available to other clients.

Apply [migration 038](../packages/db/migrations/038_bind_integration_caller.sql) and [migration 048](../packages/db/migrations/048_bind_sarvam_interaction_id.sql) if pending, then deploy the API changes. Configure the request and reply mappings in the hosted Sarvam agent. Match the symptom table's keys to the clinic's configured service keys and use `recommend_service` to verify availability.

Base URL for the endpoint suffixes below: `https://vaidhyaa.vercel.app/api/backend/v1/api/tools`. GET inputs are query parameters; POST inputs are JSON bodies.

## Required authorization for every tool

All `/v1/api/tools/*` endpoints now require a server integration token, including clinic resolution, available slots, booking, cancellation, rescheduling, patient lookups, knowledge and post-call `record-call` requests. Unauthenticated or invalid-token requests return HTTP **401** before any lookup or write.

1. Generate a token in Terminal: `openssl rand -hex 32`.
2. Save it as the secret environment variable **`INTEGRATION_API_TOKEN`** in the **API project's** Vercel environments, then redeploy. It is separate from `SARVAM_API_KEY` and `sarvam_api_key`. The hosted scope defaults to `tools:read,tools:write,health`.
3. In Sarvam, configure a fixed secret header **`X-API-Key: <that token>`** on **every API tool and the `record-call` summary POST**. `Authorization: Bearer <that token>` is also supported; choose one. Keep `Content-Type: application/json` for JSON POSTs. Never ask the caller for the token or put it in prompt text, response mappings, request bodies or query strings.
4. The existing web proxy forwards the caller's header; it does not supply or substitute a server token. No token is added to the public portal browser bundle or a `NEXT_PUBLIC_*` variable. Portal users continue using their own login tokens and clinic/doctor permissions.

During rotation, set `INTEGRATION_API_TOKEN_PREVIOUS` to the old token and `INTEGRATION_API_TOKEN` to the new one, redeploy, update all tools/webhooks, then remove the previous value and redeploy. Leaving it configured keeps the old token valid. A missing current token fails closed; it never makes the endpoint public, including in development mode.

## How to configure

1. Create the named agent variables below. Keep text/IDs/dates/errors as String variables with blank defaults. Flags must map to true/false; the prompt understands booleans or their string forms. Do not default success flags to true. Test the resulting values in Sarvam.
2. Enable inclusion of these variables in LLM context. Populate them DURING the call using the API tool's **Advanced → Save reply into variables**, as in the user's screenshot. Post-call extraction alone is insufficient.
3. Enter the response field path on the left and select the agent variable on the right. These APIs have no `data` wrapper. Nested paths use dots, such as `location.address`.
4. In the system instruction, use Sarvam's `@` picker to insert the actual variable references where the text names `@clinic_name`, etc. A pasted name alone is not a substitute for configuring its value.
5. Configure each tool's **If it fails** message to report that THIS lookup failed and its previously saved variables must not be used. A timeout/HTTP error may not update response variables. The agent must stop the affected flow rather than reusing stale facts.

Sarvam documents mid-call response mappings, variable context visibility, and the `@` picker in [Variables](https://docs.sarvam.ai/voice-agents/build/variables-personalization) and [API tools](https://docs.sarvam.ai/voice-agents/build/tools/https-tool).

## Conditional request fields: configure omission, not empty values

The tool schema lists supported fields; they are not all required in every request. Keep case-dependent fields optional and allow them to be absent. Do not hard-bind every optional parameter to a saved variable or inject every key through a fixed request template. A prompt cannot remove fields that the integration always injects independently of the agent's arguments.

**Omit means the key is absent**, not `null`, `""`, `"null"`, `"any"`, a guessed value, or a stale value. For GET tools, omit the query parameter and do not send a JSON body. For POST tools, omit the JSON property. Do not duplicate case-dependent inputs in request headers: the API accepts header fallbacks, so a stale doctor header can accidentally restrict a search even when the query omits doctor_id. Keep genuine authentication headers as configured.

Collect the required information first. Send `session_id` for patient history lookups. It is optional for cancellation and rescheduling. For other tools, send it only where listed. Keep response status and error fields out of requests.

| Tool / case | Send | Omit |
| --- | --- | --- |
| `resolve_clinic` | Dialed `clinic_phone`, provider caller ID as `caller_phone`, and **Interaction ID** in the `X-Sarvam-Interaction-Id` header | Spoken phone numbers and booking fields |
| `recommend_service`, no requested doctor | `clinic_id`, mapped `service_key`, current `reason_for_visit` | `doctor_id`, `doctor_name`, `clinic_service_id`, date/time, session/patient/search fields |
| `recommend_service`, unresolved requested name | Same base plus `doctor_name` | `doctor_id`, `clinic_service_id` and unrelated fields |
| `recommend_service`, uniquely identified doctor | Same base plus `doctor_id` | `doctor_name`, `clinic_service_id` and unrelated fields |
| `check_available_slots`, first date lookup, any doctor | `clinic_id`, validated `clinic_service_id`, `date` | Both doctor fields; all time filters including `time_preference`; `mode`, range dates and unrelated fields |
| First date lookup, requested doctor | Same base plus validated `doctor_id` | `doctor_name`, `exclude_doctor_ids`, all time filters and unrelated fields; search only that doctor |
| Exact-time recheck after the caller chooses | Date lookup base plus returned `doctor_id` and exact `time` in HH:mm | `mode`, range dates, `time_preference`, `after_time`, `before_time`, `doctor_name` |
| Rejected random doctor, search others | Fresh date-only base plus non-empty same-service `exclude_doctor_ids` | Both doctor fields, all time filters; old/random doctor cannot be sent as a restriction |
| `overview`, all times on one day | `clinic_id`, `clinic_service_id`, `mode=overview`, `date` | `from_date`, `to_date`, all four time filters, unrelated fields |
| `overview`, all available dates | `clinic_id`, `clinic_service_id`, `mode=overview` | `date`, `from_date`, `to_date`, all time filters, unrelated fields |
| `overview`, caller-requested date range | Same overview base plus known `from_date` and/or `to_date` | `date`, unknown range boundary, all time filters, unrelated fields |
| Any overview for a single doctor | Add that doctor's `doctor_id` | `doctor_name`, `exclude_doctor_ids` |
| Any overview for all eligible doctors | Optionally add genuine non-empty same-service `exclude_doctor_ids` | Both doctor fields |
| Exact-time recheck after overview | Date lookup base plus exact `time`; add chosen doctor ID only if specified, otherwise optional genuine exclusions | `mode`, range dates, `time_preference`, `after_time`, `before_time`, `doctor_name` |
| `create_appointment` / `create_appointment_fast` | `clinic_id`, `patient_name`, confirmed appointment contact as `phone`, `reason_for_visit`, accepted `doctor_id`, `clinic_service_id`, `date`, `time`, caller's `is_followup`; known `session_id` | `slot_id`, `doctor_name`, `service_key`, search/overview fields, exclusions, `appointment_id` |
| `get_appointment_status` | `clinic_id` and `phone` (caller ID, or another booked number the caller gives) in the query | `session_id`, Interaction ID header, appointment ID, doctor/service/date/time/search fields |
| `get_patient_names` | `clinic_id`, provider caller `phone`, `service_key`, `session_id` | Patient name, doctor fields, dates and booking fields |
| `get_patient_doctor` | `clinic_id`, provider caller `phone`, `service_key`, selected `patient_name`, `session_id` | Doctor fields, dates and booking fields |
| `cancel_appointment` | `clinic_id`, `phone` (the number the appointment was booked under), `appointment_id`; optional known `session_id` | Doctor/service/date/time/search fields, patient name, slot ID |
| `reschedule_appointment` write | `clinic_id`, `phone`, `appointment_id`, `new_date`, `new_time`; optional known `session_id` | Doctor/service fields, `date`, `time`, both slot-ID fields and all search/overview fields |
| `clinic_info`, services or location | `clinic_id`, relevant `topic` only | `doctor_id`, `day` and unrelated fields |
| `clinic_info`, fee | `clinic_id`, `topic=fee`, resolved `doctor_id` | `day` and unrelated fields |
| `clinic_info`, clinic timing | `clinic_id`, `topic=timing`; `day` only if requested | `doctor_id`; omit `day` for weekly summary |
| `clinic_info`, doctor schedule | `clinic_id`, `topic=doctor_availability`, resolved `doctor_id`; `day` if requested | `date`, time filters; omit `day` to use today |
| `search_clinic_knowledge` | `clinic_id`, `query` only | Session, topic, patient/doctor/service/date/time fields |
| `request_callback` | `clinic_id`, `phone`; known `session_id`, `name`, `reason` only | Unknown optional details, `patient_name`, `patient_phone`, all booking/search fields |
| `record_call` | `clinic_id`, `outcome`, `summary`; Sarvam's `interaction_id`, known `session_id`, `patient_name`, provider metadata as `caller_phone`, actual individual timing fields | Unknown optional values, `patient_id`, `patient_phone`, `phone`, all booking/search and unconfigured fields |

The default Sarvam booking flow is date-first:

| Step | Send | Omit |
| --- | --- | --- |
| First lookup after the caller gives a date | No time fields | `time`, `time_preference`, `after_time`, `before_time` |
| Caller chooses an exact time from the spoken windows | `time` in 24-hour HH:mm | `time_preference`, `after_time`, `before_time` |
| Nearby suggestion is chosen | Recheck that suggestion as exact `time` | `time_preference`, `after_time`, `before_time` |

Do not configure or send `time_preference` in this default flow. The endpoint may continue accepting `time_preference`, `after_time` and `before_time` for older clients, but those are compatibility filters, not inputs for the Sarvam date-first conversation. Switching from overview to search removes `mode=overview` and range fields; switching to overview removes all time filters.

## 1. resolve_clinic

GET `/clinic-by-phone` at call start. Send `clinic_phone` from the inbound line and `caller_phone` (or `caller_number`) from the provider’s caller ID metadata. Map `caller_phone` directly from telephony. The agent must never fill it from spoken input. Caller ID is required for appointment status, patient history, cancellations and reschedules. General inquiries and new bookings remain available without caller ID. Offer staff assistance for restricted actions when caller ID is unavailable.

Set the `X-Sarvam-Interaction-Id` header to Sarvam’s built-in **Interaction ID** using the `@` picker. Vaidhyaa binds that ID to the clinic and verified caller for the current call.

| Response field path | Save into variable |
| --- | --- |
| `found` | `clinic_found` |
| `error` | `clinic_error` |
| `clinicId` | `clinic_id` |
| `clinicName` | `clinic_name` |
| `sessionId` | `session_id` |
| `callerPhoneVerified` | `caller_phone_verified` |
| `callerPhone` | `caller_phone` |
| `currentDate` | `clinic_current_date` |
| `timezone` | `clinic_timezone` |
| `timing.hoursSummary` | `clinic_hours_summary` |
| `location.address` | `clinic_address` |

For Indian caller IDs, `callerPhone` returns the 10-digit number.

The last four clinic identity/details mappings match the screenshot's naming. Add the other mappings too; clinic ID alone does not supply the date reference or success signal.

## 2. recommend_service

GET `/recommend-service`. Always send `clinic_id`. The agent chooses `service_key` from the prompt table and includes the current `reason_for_visit`. Add `doctor_name` only for an explicitly requested doctor, or `doctor_id` when uniquely resolved. Omit outdated doctor/service arguments.

| Response field | Save into variable |
| --- | --- |
| `matched` | `recommend_matched` |
| `error` | `recommend_error` |
| `clinicServiceId` | `recommend_service_id` |
| `serviceName` | `recommend_service_name` |
| `serviceKey` | `recommend_service_key` |
| `doctorId` | `recommend_doctor_id` |
| `doctorName` | `recommend_doctor_name` |
| `doctorSelection` | `recommend_doctor_selection` |
| `doctorChoicesText` | `recommend_doctor_choices_text` |
| `availableServicesText` | `recommend_available_services_text` |
| `serviceChoicesText` | `recommend_service_choices_text` |

New scalar fields avoid array mappings:

```json
{
  "doctorChoicesText": "Dr. Arun (MBBS) | doctor_id=doctor-a\nDr. Bala (MD) | doctor_id=doctor-b",
  "availableServicesText": "General Consultation, Pediatric Consultation",
  "serviceChoicesText": "General Consultation | service_key=general_consultation | clinic_service_id=service-general"
}
```

These are companion fields in the full recommendation response, not a new endpoint. Candidate doctor IDs are for tool inputs only and must never be spoken. On ambiguity/mismatch, the text contains relevant actual candidates. A successful recommendation has `error=""`; failed routing has a non-empty error. Without a requested doctor, `matched=true` plus `doctorSelection=pending_availability` and null doctor ID/name is expected. Ignore any old doctor variable if null mappings are skipped; never pass it to an all-doctor search.

## 3. check_available_slots

GET `/check-slots`.

- First date lookup: `clinic_id`, validated `clinic_service_id`, `date`; omit every time filter, including `time_preference`.
- Exact-time recheck: use the same clinic/service/date, the doctor selected by the first lookup, and exact `time` in HH:mm. Omit `time_preference`, `after_time` and `before_time`.
- Requested doctor: add `doctor_id` from validated caller preference. Any doctor: omit both doctor ID and name. An earlier random offer must not restrict a new preference search.
- Declined random doctor: add its ID to comma-separated `exclude_doctor_ids`. The response echoes this list into the saved rejection variable; new service searches omit it to reset it.
- Explicit overview request: `mode=overview`; use `date` for one day or omit `date` for future available dates. Optional `from_date`/`to_date` restrict the range. Omit all time filters. Restrict doctor/exclusions as requested.

Use `slots_success` and `slots_error` to handle rejected input. An impossible date such as `2026-02-30` returns HTTP 200 with `success=false` and `error="invalid_date"`. Invalid range dates return `invalid_date_range`. Malformed IDs return `invalid_clinic_id`, `invalid_doctor_id`, or `invalid_clinic_service_id`. A doctor or service unavailable in the clinic returns `doctor_not_found` or `service_not_found`. If the doctor does not offer the selected service, the error is `doctor_service_mismatch`. Ask for corrected input before trying the lookup again.

| Response field | Save into variable |
| --- | --- |
| `success` | `slots_success` |
| `error` | `slots_error` |
| `availabilityStatus` | `slots_availability_status` |
| `hasAvailability` | `slots_has_availability` |
| `suggestAnotherDate` | `slots_suggest_another_date` |
| `doctorSelection` | `slots_doctor_selection` |
| `doctorId` | `slots_doctor_id` |
| `doctorName` | `slots_doctor_name` |
| `clinicServiceId` | `slots_service_id` |
| `date` | `slots_date` |
| `dateDisplay` | `slots_date_display` |
| `availabilityWindowsText` | `availability_windows_text` |
| `slotFrequencyMinutes` | `slot_frequency_minutes` |
| `slotFrequencyText` | `slot_frequency_text` |
| `requestedTime` | `requested_time` |
| `requestedTimeAvailable` | `requested_time_available` |
| `nearbySlotsText` | `nearby_slots_text` |
| `availableSlotsText` | `available_slots_text` |
| `excludedDoctorIdsText` | `rejected_doctor_ids` |
| `availableDatesText` | `available_dates_text` |
| `availabilityText` | `doctor_availability_text` |
| `availabilityChoicesText` | `doctor_availability_choices_text` |

The first search fills the selected doctor/date, `availabilityWindowsText`, and slot frequency fields. Speak every 24-hour window and the frequency before asking for an exact time. Example: `availabilityWindowsText="10:00-13:00, 14:00-18:00"`, `slotFrequencyMinutes=30`, and `slotFrequencyText="every 30 minutes"`. Gaps between windows are not bookable.

After the caller chooses a time, run the exact-time recheck. `requestedTime` echoes the normalized HH:mm value. Continue only when `requestedTimeAvailable=true`. When false, `nearbySlotsText` contains comma-separated nearby same-day HH:mm alternatives; offer them, wait for a choice, and recheck the chosen alternative. Never derive a valid slot merely from a range and frequency.

`availableSlotsText` remains a legacy compatibility field for exact slot starts; no `slots` array is returned. New Sarvam speech should use the window/frequency fields for the first turn and the requested-time/nearby fields for the second turn. Overview fills the date/availability text fields and does not select a doctor randomly. Never book directly from an overview; recheck the chosen doctor/date/exact time in normal search.

`availabilityChoicesText` is a flat string with doctor IDs, qualifications and actual dates/times, e.g. `Dr. Arun (MBBS) | doctor_id=doctor-a | 2026-11-04: 09:00, 09:30`. This allows a selected doctor's ID to be used without reading `doctorAvailability` arrays. Use `doctor_availability_text` for speech and `doctor_availability_choices_text` for internal matching.

Searches choose uniformly among doctors with matching slots, not by creation order or slot count. Keep that returned doctor fixed for the exact-time recheck and booking. An explicit doctor remains fixed for windows and nearby alternatives. Legacy clients may still use `after_time`, `before_time`, or `time_preference`, but the default Sarvam flow does not. Queries stay within the fixed 45-day booking horizon; overview across days runs only on explicit request.

## 4. create_appointment

POST `/create-appointment` or `/create-appointment-fast`. After confirmation, send only `clinic_id`, `patient_name`, `phone`, `reason_for_visit`, accepted `doctor_id`, `clinic_service_id`, `date`, `time` in HH:mm, and the caller's `is_followup`; include `session_id` when available. Omit `slot_id` and all search-only fields. Use current slot variables, never an older random doctor.

`is_followup` is an optional boolean on both endpoints: `true` for a follow-up consultation, `false` for a new consultation. Omission defaults to `false` for existing integrations. JSON booleans are preferred; strings `"true"`/`"false"` are also accepted for Sarvam variables. Invalid values such as `"new"`, `"follow_up"`, `1`, `0`, `null`, and blank strings return `error="invalid_is_followup"` before booking. Save the caller's choice in a Boolean input variable named `is_followup` and map it into the request body. If unclear, ask before confirmation; a past appointment or an existing phone number alone does not make this booking a follow-up. The value is stored in `appointment_requests.is_followup`, which supplies the portal's New/Follow-up label and analytics. No migration is needed.

Example request for a follow-up (replace the ID placeholders):

```json
{
  "clinic_id": "<clinic UUID>",
  "patient_name": "Rajan Kumar",
  "phone": "9876543210",
  "reason_for_visit": "Follow-up for knee pain",
  "doctor_id": "<doctor UUID>",
  "clinic_service_id": "<service UUID>",
  "date": "2026-12-15",
  "time": "10:00",
  "is_followup": true
}
```

Call this only after the latest exact-time recheck returned the same `requestedTime` with `requestedTimeAvailable=true` and the caller explicitly confirmed the full read-back. If booking returns `invalid_slot` or `invalid_slot_time`, re-run the exact-time availability check. When that response has `requestedTimeAvailable=false`, offer `nearbySlotsText`, recheck the caller's new choice, and obtain confirmation again before another booking attempt.

| Response field | Save into variable |
| --- | --- |
| `error` | `booking_error` |
| `status` | `booking_status` |
| `missingFieldsText` | `booking_missing_fields_text` |
| `appointmentId` | `booking_appointment_id` |
| `isFollowup` | `booking_is_followup` |

`missingFieldsText` is a new scalar companion to the legacy `missing` array. Success explicitly clears `error` and `missingFieldsText` to empty strings. `confirmed` means booked; `pending` means awaiting clinic confirmation. Check error first so old status values cannot turn a failed booking into success. `/create-appointment-fast` exposes the same scalar response fields if that alternative tool is used; do not call both creation tools for one booking.

## 5. get_appointment_status

GET `/appointment-status`. Send only `clinic_id` and `phone` in the query. No `session_id`, Interaction ID header or OTP is needed. Use the provider’s caller ID as `phone`; if the caller says the appointment was booked under another number, call the same tool again with that number. Errors: `clinic_id_required`, `invalid_clinic_id`, `phone_required`, `invalid_phone`, `no_appointment_found` (no upcoming appointment, and none earlier today), `appointment_time_passed` (no upcoming appointment, but an active appointment booked for today has already passed its time; the response still carries `doctorName`, `patientName`, `dateDisplay` and `timeText` for that appointment). Appointments from earlier days are reported as `no_appointment_found`.

| Response field | Save into variable |
| --- | --- |
| `error` | `status_error` |
| `found` | `status_found` |
| `appointmentId` | `status_appointment_id` |
| `patientName` | `status_patient_name` |
| `doctorId` | `status_doctor_id` |
| `doctorName` | `status_doctor_name` |
| `clinicServiceId` | `status_service_id` |
| `date` | `status_date` |
| `dateDisplay` | `status_date_display` |
| `time` | `status_time` |
| `timeText` | `status_time_text` |
| `statusDisplay` | `status_display` |

Only use details when this call succeeded, `status_error` is empty and `status_found=true`. The endpoint returns one appointment. Keep these separate from booking-search variables to avoid cancelling/rescheduling a different record.

Cancellation and rescheduling need only `clinic_id`, the booked `phone` and `status_appointment_id`; no `session_id`, Interaction ID or OTP is required. For an appointment found under a different number, send that booked number as `phone`.

## 6. cancel_appointment

POST `/cancel-appointment` after explicit confirmation. Send `clinic_id`, the number the appointment was booked under as `phone`, and the exact `appointment_id` UUID from status. Include `session_id` only if known; it is not required. The phone must match the appointment. Errors: `phone_required`, `invalid_phone`, `appointment_not_found`, `appointment_not_active`.

| Response field | Save into variable |
| --- | --- |
| `error` | `cancel_error` |
| `cancelled` | `cancelled` |
| `submitted` | `cancel_submitted` |
| `actionRequestId` | `cancel_request_id` |

Check `cancel_error` first. `cancelled=true` means the appointment was cancelled. `cancel_submitted=true` means the clinic must approve the request.

## 7. reschedule_appointment

POST `/reschedule-appointment`, after confirmation: only `clinic_id`, the booked `phone`, `appointment_id`, `new_date` and `new_time` in HH:mm; include `session_id` only if known. The phone must match the appointment. No session or Interaction ID is required. Omit `date`, `time`, both slot IDs and doctor/service/search fields. Check availability separately for the existing appointment's doctor/service.

| Response field | Save into variable |
| --- | --- |
| `error` | `reschedule_error` |
| `submitted` | `reschedule_submitted` |
| `actionRequestId` | `reschedule_request_id` |

An empty error and `submitted=true` mean the clinic still needs to review the request. Retrying the same pending request in the same call returns its existing ID. For `reschedule_already_pending`, explain that a request is already awaiting review and offer staff assistance.

## 8. clinic_info

GET `/clinic-info`, inputs `clinic_id`, `topic`, optional `doctor_id`, `day`. Use `topic=services` for the service catalogue and an alphabetical, comma-separated list of active clinic doctors. The list includes doctors without a service assignment.

| Response field | Save into variable |
| --- | --- |
| `error` | `info_error` |
| `found` | `info_found` |
| `servicesText` | `info_services_text` |
| `doctorNamesText` | `info_doctor_names_text` |
| `doctorName` | `info_doctor_name` |
| `consultationFee` | `info_consultation_fee` |
| `followupFee` | `info_followup_fee` |
| `hoursSummary` | `info_hours_summary` |
| `day` | `info_day` |
| `hours` | `info_hours` |
| `available` | `info_available` |
| `timingsText` | `info_timings_text` |
| `address` | `info_address` |

Only fields for the CURRENT topic are fresh; ignore unrelated variables left by other topics. `timingsText` is a new flat companion to `timings`, e.g. `9:00 AM - 1:00 PM, 4:00 PM - 7:00 PM`. A closed clinic day returns found=false with hours=closed; a missing doctor schedule returns available=false and timingsText empty. Fees are formatted strings or empty when unavailable.

On a services response with `info_error` empty, read `info_doctor_names_text` as a String. It is empty when the clinic has no active doctors. `info_found` describes the service catalogue.

## 9. search_clinic_knowledge

GET `/search-knowledge`, inputs `clinic_id`, `query`.

| Response field | Save into variable |
| --- | --- |
| `error` | `knowledge_error` |
| `found` | `knowledge_found` |
| `answer` | `knowledge_answer` |
| `score` | `knowledge_score` |

Only use a fresh found=true result with sufficient score (at least 0.6 when provided). A found=false result must not reuse an older answer.

## 10. request_callback

POST `/request-callback`, inputs `clinic_id`, `phone`; include only known `session_id`, `name`, `reason`. Omit unknown optional values, booking/search fields and the incorrect aliases `patient_name`/`patient_phone`.

| Response field | Save into variable |
| --- | --- |
| `error` | `callback_error` |
| `submitted` | `callback_submitted` |
| `callbackRequestId` | `callback_request_id` |

Require an empty error, submitted=true and a non-empty ID. No inserted record now reports submitted=false with callback_create_failed, preventing stale saved IDs from implying success.

## 11. record_call

POST `/record-call` with `clinic_id`, `outcome`, and `summary`. Send `patient_name` as text when known. Map `caller_phone` directly to the original provider caller ID. Keep the confirmed appointment number in the booking tool's `phone` field for patient WhatsApp messages. Include `session_id` and each measured `started_at`, `ended_at`, and `duration_seconds` field when available. Omit `patient_id`, `patient_phone`, `phone`, unknown optional values, and unrelated booking or search fields.

In the JSON body, map `interaction_id` to Sarvam's built-in **Interaction ID**. This also links calls that finish before `resolve_clinic` returns a session. Vaidhyaa can link an existing summary from the session when `resolve_clinic` saved the same Sarvam Interaction ID.

Send `summary` as nonblank plain text. Prefer `appointment_booked`, `appointment_cancelled`, `appointment_rescheduled`, `general_inquiry`, `callback_requested`, or `emergency` for `outcome`; use `other` when no category accurately describes the call. A pending reschedule/cancellation request is not a completed change. Existing summaries with missing or unrecognized outcomes remain visible as **Other call**. The inbox shows the last 30 days using the actual call start, or its saved creation time when the start is missing or its stored value is later than creation. This fallback also applies to the 45-day database retention window. Refresh the inbox after new summaries arrive.

Use measured call start and end times from the integration. Omit times the integration did not provide. ISO timestamps with offsets identify an exact instant. An offset-free ISO timestamp such as `2026-12-03T21:54:00` uses the clinic timezone. The database stores the clinic wall clock alongside each measured instant. The inbox API returns `occurred_at_local` for display and uses the effective instant for filtering and retention. Earlier call rows keep their existing display fallback.

| Response field | Save into variable |
| --- | --- |
| `error` | `record_error` |
| `success` | `record_success` |
| `callId` | `record_call_id` |

Use actual outcomes and timings, never invented values. Do not describe a pending request as confirmed.

### Inbound call transcript webhook

1. Apply [migration 050](../packages/db/migrations/050_sarvam_call_transcripts.sql) to the database for the API environment being deployed.
2. In the Sarvam workspace, open **Settings → Webhooks → Add webhook**. Name it **Vaidhyaa Call Transcripts** and set **Callback URL** to `https://vaidhyaa.vercel.app/api/backend/v1/webhooks/sarvam/call-completed` for Production. Leave custom headers blank. Save the webhook and copy its signing secret. [Sarvam webhook setup](https://docs.sarvam.ai/voice-agents/settings/webhooks)
3. In the **Vercel API project**, set `SARVAM_WEBHOOK_SIGNING_SECRET` to the full `whsec_…` value and `SARVAM_WEBHOOK_ID` to the saved `webhook_id`. To find the ID, [list webhook configs](https://docs.sarvam.ai/api-reference/webhook-configs/list) in the same `sarvam_org_id` and `sarvam_workspace_id` that Vaidhyaa uses. Redeploy the API. Use the matching callback URL, signing secret, and webhook ID for each Vercel environment that should receive calls.
4. Open **Deploy → Inbounds** in Sarvam, edit each existing clinic deployment, select **Vaidhyaa Call Transcripts** in the **Webhook** picker, and save. Vaidhyaa attaches `SARVAM_WEBHOOK_ID` automatically to newly created deployments. Each inbound line must have a matching deployment ID in `clinic_agent_deployments` for that workspace. [Sarvam inbound deployments](https://docs.sarvam.ai/voice-agents/deploy/inbounds)
5. Keep the summary POST configured as above, including the integration token header and `interaction_id` mapping. Place a test call to the clinic's agent number and hang up. Confirm a completed delivery in [Sarvam webhook deliveries](https://docs.sarvam.ai/api-reference/deployments/webhooks/list), then open the call in **Call Inbox** to see its summary and transcript.

The native call-completion webhook sends the transcript automatically. Vaidhyaa verifies the signature with the saved webhook secret before storing the turns. Transcript access follows the clinic's retention settings and the Call Inbox display window. [Sarvam payload and signature](https://docs.sarvam.ai/api-reference/deployments/webhooks/webhook-payload)

## 12. get_patient_names

**Tool description:** Get the unique patient names recorded for this phone number and service in this clinic, using appointments dated strictly before today in the clinic's timezone. Returns names as one comma-separated text field.

GET `/patient-names`. Send `clinic_id`, the provider’s caller ID as `phone`, `service_key`, and `session_id` from resolve_clinic. For `verified_call_required`, offer staff assistance. All of today's appointments and future appointments are excluded, even if today's appointment time has already passed. Previous appointments in any status are eligible. Indian local, `+91`, `0091`, and common spacing/punctuation formats match the same phone; unrelated international numbers do not match by their last ten digits. Repeated names are deduplicated ignoring case and extra spaces. Historical appointments with no patient ID are supported.

Example response (no `data` wrapper):

```json
{
  "success": true,
  "found": true,
  "error": "",
  "patientNamesText": "Latha, Rajan Kumar",
  "patientCount": 2
}
```

| Response field | Save into variable |
| --- | --- |
| `success` | `patient_lookup_success` |
| `found` | `patient_lookup_found` |
| `error` | `patient_lookup_error` |
| `patientNamesText` | `patient_names_text` |
| `patientCount` | `patient_names_count` |

Require `success=true` and an empty error before using the result. When `found=true`, use `@patient_names_text` to ask which patient's history the caller wants. If the count is one, confirm that single name. Save the selected full name as `patient_name`. When no past appointments match, the response has `success=true`, `found=false`, `error=""`, `patientNamesText=""`, `patientCount=0`; collect the patient's details for the normal new-booking flow if appropriate. A missing required parameter or invalid input returns `success=false`, `found=false`, a nonempty error, and cleared text/count fields.

## 13. get_patient_doctor

**Tool description:** Get the doctor recorded on the most recent past appointment for the selected patient, phone number, service key and clinic. Use this to look up that patient's previous doctor.

GET `/patient-doctor`. Send `clinic_id`, the provider’s caller ID as `phone`, `service_key`, `patient_name`, and `session_id` from resolve_clinic. For `verified_call_required`, offer staff assistance. Patient name matches the full name, ignoring case and repeated spaces; it is not a partial-name search. The database chooses the latest appointment date/time strictly before today in the clinic's timezone, with creation time and appointment ID as deterministic tie-breakers. All of today's and future appointments are excluded. Doctor joins are restricted to the same clinic. The result comes from the patient's appointment record, not the order of the clinic's doctor list.

Example response:

```json
{
  "success": true,
  "found": true,
  "error": "",
  "patientName": "Rajan Kumar",
  "doctorId": "00000000-0000-0000-0000-000000000101",
  "doctorName": "Asha"
}
```

| Response field | Save into variable |
| --- | --- |
| `success` | `patient_doctor_success` |
| `found` | `patient_doctor_found` |
| `error` | `patient_doctor_error` |
| `patientName` | `matched_patient_name` |
| `doctorId` | `patient_doctor_id` |
| `doctorName` | `patient_doctor_name` |

Use the returned doctor only when `success=true`, `found=true`, and `error=""`. No matching past appointment returns `success=true`, `found=false`, `error=""`, and blank patient/doctor fields. If the latest appointment's doctor record cannot be resolved, the response is `success=false`, `found=false`, `error="doctor_not_found"`, with blank patient/doctor fields. Other validation errors also clear all name/ID fields. On HTTP failure, ignore previous values and follow the tool's failure message. Doctor names are returned as saved; no prefix is stored or added by this lookup.

These are read-only history lookups. A previous doctor may no longer be active or offer that service. Validate routing/current availability before making a new booking, preserve any explicit doctor preference from the caller, and keep the existing appointment-status flow for cancellation/rescheduling. These lookups use the existing caller-session binding migration `038_bind_integration_caller.sql`.

## Final validation

- Confirm every `@variable` in the prompt exists and its API field is mapped. No prompt rule relies on an array being parsed by Sarvam.
- Test success, business error, not-found and HTTP failure paths. Read each current error first; transport failures invalidate previous values even if mappings were not updated.
- Verify concern-only booking maps the table key without a catalogue tool call, then searches all eligible doctors. Named-doctor booking stays restricted after validation; ambiguity uses saved doctor-choice text.
- Verify same-day fallback, rejection exclusions, explicit overview and exact-time booking preserve the accepted doctor/date/time.
- Deploy API plus these mappings and the replacement prompt together. A variable name in the instruction does not create its value automatically.
