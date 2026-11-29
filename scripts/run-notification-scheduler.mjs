/* global process, console, URL, fetch, AbortSignal */
// Run once a minute from a persistent scheduler; credentials stay in its environment.
const base = process.env.NOTIFICATION_API_BASE_URL;
const secret = process.env.CRON_SECRET;
if (!base || !secret) {
  console.error('NOTIFICATION_API_BASE_URL and CRON_SECRET are required.');
  process.exitCode = 1;
} else {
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
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/internal/jobs/notifications`;
    const response = await fetch(url, {
      headers: { authorization: `Bearer ${secret}` },
      redirect: 'error',
      signal: AbortSignal.timeout(55_000),
    });
    if (!response.ok) {
      console.error(`Notification scheduler request failed (HTTP ${response.status}).`);
      process.exitCode = 1;
    } else {
      const body = await response.json();
      const result =
        body && typeof body === 'object' && Object.hasOwn(body, 'data') ? body.data : body;
      if (!result || typeof result !== 'object' || Array.isArray(result) || body.error)
        throw new Error('Invalid scheduler response');
      if (result.disabled === true) {
        console.error('Notification scheduling is disabled on the API.');
        process.exitCode = 1;
      } else {
        console.info('Notification scheduler run completed.');
      }
    }
  } catch {
    console.error('Notification scheduler request could not be completed.');
    process.exitCode = 1;
  }
}
