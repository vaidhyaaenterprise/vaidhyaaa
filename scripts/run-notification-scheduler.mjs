/* global process, console, URL, fetch, AbortSignal */
// Run from a persistent scheduler with credentials supplied by its environment.
const base = process.env.NOTIFICATION_API_BASE_URL;
const secret = process.env.CRON_SECRET;
const expectedReminderLeadHours = 3;
if (!base || !secret) {
  console.error('NOTIFICATION_API_BASE_URL and CRON_SECRET are required.');
  process.exitCode = 1;
} else {
  const target = {};
  try {
    const url = new URL(base);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new Error('Invalid API base URL');
    target.targetHost = url.hostname;
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/internal/jobs/notifications`;
    const response = await fetch(url, {
      headers: { authorization: `Bearer ${secret}` },
      redirect: 'error',
      signal: AbortSignal.timeout(55_000),
    });
    if (!response.ok) {
      console.error(`Notification scheduler request failed (HTTP ${response.status}).`, target);
      process.exitCode = 1;
    } else {
      const body = await response.json();
      const result =
        body && typeof body === 'object' && Object.hasOwn(body, 'data') ? body.data : body;
      if (!result || typeof result !== 'object' || Array.isArray(result) || body.error)
        throw new Error('Invalid scheduler response');

      const lead = result.reminderLeadHours;
      if (lead !== undefined) {
        if (!Number.isSafeInteger(lead) || lead <= 0) throw new Error('Invalid reminder lead time');
        target.reminderLeadHours = lead;
      }

      if (result.disabled === true) {
        console.error('Notification scheduling is disabled on the API.', target);
        process.exitCode = 1;
      } else {
        if (typeof result.skipped !== 'boolean') throw new Error('Invalid scheduler response');
        const summary = { ...target };
        for (const [key, value] of Object.entries({
          remindersQueued: result.remindersQueued,
          digestsQueued: result.digestsQueued,
          announcementsQueued: result.announcementsQueued,
          outboxQueued: result.outbox?.queued,
          outboxFailed: result.outbox?.failed,
        })) {
          if (value === undefined) continue;
          if (!Number.isSafeInteger(value) || value < 0)
            throw new Error('Invalid scheduler counts');
          summary[key] = value;
        }

        if (lead === undefined) {
          console.warn('Reminder lead time unreported. Check the API deployment version.', target);
        } else if (lead !== expectedReminderLeadHours) {
          console.warn('The API reports a different reminder lead time than three hours.', target);
        }

        if (result.skipped) {
          console.info('The API skipped this notification scheduler run.', summary);
        } else if (summary.outboxFailed > 0) {
          console.error('The API could not queue all pending notifications.', summary);
          process.exitCode = 1;
        } else {
          console.info('Notification scheduler run completed.', summary);
        }
      }
    }
  } catch {
    console.error('Notification scheduler request could not be completed.', target);
    process.exitCode = 1;
  }
}
