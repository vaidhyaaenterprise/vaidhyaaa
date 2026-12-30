import { expect, test } from '@playwright/test';

test('the booking recording drives the transcript and booking outcome', async ({ page }) => {
  await page.goto('/demo');
  const player = page.locator('audio');
  const transcript = page.getByRole('list', { name: 'Tamil transcript of Book an appointment' });
  const outcome = page.getByRole('complementary', { name: 'Sample call outcome' });
  const position = page.getByRole('slider', { name: 'Recording position' });
  await expect(position).toBeEnabled();
  await player.evaluate((audio) => {
    (audio as HTMLAudioElement).muted = true;
  });
  await page.getByRole('button', { name: 'Play sample call', exact: true }).click();
  await expect(outcome.getByRole('heading', { name: 'Booking in progress' })).toBeVisible();
  await expect
    .poll(() => player.evaluate((audio: HTMLAudioElement) => audio.currentTime))
    .toBeGreaterThan(0);

  await player.evaluate((audio: HTMLAudioElement) => {
    audio.currentTime = 9.5;
  });
  await expect(transcript.getByText(/நாளைக்கு ஹாஸ்பிடலுக்கு அப்பாயிண்ட்மெண்ட்/)).toBeVisible();
  await expect(transcript.getByText(/உங்க அப்பாயிண்ட்மெண்ட் புக் பண்ணியாச்சு/)).toHaveCount(0);

  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Resume', exact: true })).toBeVisible();
  await position.press('Home');
  await expect(transcript.getByRole('listitem')).toHaveCount(0);

  await player.evaluate((audio: HTMLAudioElement) => {
    audio.currentTime = 123;
  });
  await expect(outcome.getByRole('heading', { name: 'Appointment created' })).toBeVisible();
  await expect(outcome.getByText('Dr. Sachin')).toBeVisible();
  await expect(transcript.getByText(/உங்க அப்பாயிண்ட்மெண்ட் புக் பண்ணியாச்சு/)).toBeVisible();

  await page.getByRole('button', { name: 'English transcript' }).click();
  await expect(
    page.getByRole('list', { name: 'English transcript of Book an appointment' }),
  ).toContainText('Your appointment is booked.');
  await expect(player).toHaveAttribute('src', '/audio/appointment-booking.mp3');

  await page.getByRole('button', { name: 'Emergency call' }).click();
  await expect(player).toHaveAttribute('src', '/audio/emergency-call.mp3');
  await expect(page.getByRole('button', { name: 'Play sample call', exact: true })).toBeVisible();
});

test('the reschedule recording reveals the original conversation and pending request', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/demo');
  await page.getByRole('button', { name: 'Reschedule request' }).click();

  const player = page.locator('audio');
  const transcript = page.getByRole('list', { name: 'Original transcript of Reschedule request' });
  const outcome = page.getByRole('complementary', { name: 'Sample call outcome' });
  await expect(player).toHaveAttribute('src', '/audio/appointment-reschedule.mp3');
  await expect(page.getByRole('slider', { name: 'Recording position' })).toBeEnabled();
  await expect(transcript).not.toContainText(/\[Tool\]|get_appointment_status|\b\d{10,}\b/);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390);

  await player.evaluate((audio: HTMLAudioElement) => {
    audio.muted = true;
  });
  await page.getByRole('button', { name: 'Play sample call', exact: true }).click();
  await expect(outcome.getByRole('heading', { name: 'Reschedule in progress' })).toBeVisible();
  await expect(transcript).not.toContainText('I have submitted the request');
  await expect
    .poll(() => player.evaluate((audio: HTMLAudioElement) => audio.currentTime))
    .toBeGreaterThan(0);

  await player.evaluate((audio: HTMLAudioElement) => {
    audio.currentTime = 43;
  });
  await expect(transcript.getByText('Yeah, check for tomorrow, check for Monday.')).toHaveAttribute(
    'lang',
    'en',
  );
  await expect(transcript).not.toContainText('Since today is Friday');

  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Resume', exact: true })).toBeVisible();
  await player.evaluate((audio: HTMLAudioElement) => {
    audio.currentTime = 86;
  });
  await expect(outcome.getByRole('heading', { name: 'Reschedule requested' })).toBeVisible();
  await expect(outcome).toContainText('Pending confirmation');
  await expect(outcome).toContainText('26 December 2026 · 9:30 AM');
  await expect(outcome).toContainText('28 December 2026 · 10:00 AM');
  await expect(transcript).toContainText('I have submitted the request');
  await expect(transcript).not.toContainText('Thank you for calling Harsha clinic.');

  await player.evaluate((audio: HTMLAudioElement) => {
    audio.currentTime = 100;
  });
  await expect(transcript).toContainText('Thank you for calling Harsha clinic.');
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await page.getByRole('button', { name: 'Book an appointment' }).click();
  await expect(player).toHaveAttribute('src', '/audio/appointment-booking.mp3');
  await expect(page.getByRole('button', { name: 'Play sample call', exact: true })).toBeVisible();
  await expect.poll(() => player.evaluate((audio: HTMLAudioElement) => audio.currentTime)).toBe(0);
});

test('the fees recording reveals the fee, availability, and closing at their spoken times', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/demo');
  await page.getByRole('button', { name: 'Fees & hours' }).click();

  const player = page.locator('audio');
  const transcript = page.getByRole('list', { name: 'Tamil transcript of Fees & hours' });
  const outcome = page.getByRole('complementary', { name: 'Sample call outcome' });
  await expect(player).toHaveAttribute('src', '/audio/doctor-fees.mp3');
  await expect(page.getByRole('slider', { name: 'Recording position' })).toBeEnabled();
  await expect(transcript).not.toContainText(/\[Tool\]|get_doctor_fee|check_available_slots/);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390);

  await player.evaluate((audio: HTMLAudioElement) => {
    audio.muted = true;
  });
  await page.getByRole('button', { name: 'Play sample call', exact: true }).click();
  await expect(outcome.getByRole('heading', { name: 'Checking fees and hours' })).toBeVisible();
  await expect
    .poll(() => player.evaluate((audio: HTMLAudioElement) => audio.currentTime))
    .toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();

  await player.evaluate((audio: HTMLAudioElement) => {
    audio.currentTime = 57;
  });
  await expect(transcript).toContainText('எங்க கிளினிக்ல Dr. Sachin இருக்காங்க.');
  await expect(transcript).not.toContainText('fee இருநூறு ரூபா');

  await player.evaluate((audio: HTMLAudioElement) => {
    audio.currentTime = 58.5;
  });
  await expect(transcript).toContainText('fee இருநூறு ரூபா');
  await expect(transcript).not.toContainText('ஒவ்வொரு 15 minutes-க்கும்');
  await expect(outcome).not.toContainText('₹200');

  await player.evaluate((audio: HTMLAudioElement) => {
    audio.currentTime = 87;
  });
  await expect(outcome.getByRole('heading', { name: 'Question answered' })).toBeVisible();
  await expect(outcome).toContainText('Dr. Sachin');
  await expect(outcome).toContainText('₹200');
  await expect(outcome).toContainText('26 December 2026 · 9:00 AM–1:00 PM');
  await expect(outcome).toContainText('Every 15 minutes');
  await expect(transcript).not.toContainText('எனக்கு ரொம்ப சந்தோஷம்');

  await player.evaluate((audio: HTMLAudioElement) => {
    audio.currentTime = 94;
  });
  await expect(transcript).toContainText('எனக்கு ரொம்ப சந்தோஷம்');
  await page.getByRole('button', { name: 'English transcript' }).click();
  await expect(
    page.getByRole('list', { name: 'English transcript of Fees & hours' }),
  ).toContainText('His consultation fee is ₹200.');
});

test('the emergency recording reveals the urgent guidance and closing at their spoken times', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/demo');
  await page.getByRole('button', { name: 'Emergency call' }).click();

  const player = page.locator('audio');
  const transcript = page.getByRole('list', { name: 'Tamil transcript of Emergency call' });
  const outcome = page.getByRole('complementary', { name: 'Sample call outcome' });
  await expect(player).toHaveAttribute('src', '/audio/emergency-call.mp3');
  await expect(page.getByRole('slider', { name: 'Recording position' })).toBeEnabled();
  await expect(transcript).not.toContainText(/\[Tool\]|\[End Conversation\]/);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390);

  await player.evaluate((audio: HTMLAudioElement) => {
    audio.muted = true;
  });
  await page.getByRole('button', { name: 'Play sample call', exact: true }).click();
  await expect(outcome.getByRole('heading', { name: 'Call in progress' })).toBeVisible();
  await expect
    .poll(() => player.evaluate((audio: HTMLAudioElement) => audio.currentTime))
    .toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();

  await player.evaluate((audio: HTMLAudioElement) => {
    audio.currentTime = 26;
  });
  await expect(transcript).toContainText('உடனே புக் பண்ணு');
  await expect(transcript).not.toContainText('nearest hospital');
  await expect(outcome.getByRole('heading', { name: 'Call in progress' })).toBeVisible();

  await player.evaluate((audio: HTMLAudioElement) => {
    audio.currentTime = 33;
  });
  await expect(transcript).toContainText('nearest hospital');
  await expect(outcome.getByRole('heading', { name: 'Emergency guidance given' })).toBeVisible();
  await expect(outcome).toContainText('Severe chest pain');
  await expect(outcome).toContainText('None booked');
  await expect(outcome).not.toContainText('alert raised');
  await expect(transcript).not.toContainText('108');

  await player.evaluate((audio: HTMLAudioElement) => {
    audio.currentTime = 48.5;
  });
  await expect(transcript).toContainText('108');
  await expect(transcript).not.toContainText('கவனமா இருங்க');
  await player.evaluate((audio: HTMLAudioElement) => {
    audio.currentTime = 62;
  });
  await expect(transcript).toContainText('கவனமா இருங்க');

  await page.getByRole('button', { name: 'English transcript' }).click();
  await expect(
    page.getByRole('list', { name: 'English transcript of Emergency call' }),
  ).toContainText('I can’t call emergency services.');
  await expect(player).toHaveAttribute('src', '/audio/emergency-call.mp3');
});
