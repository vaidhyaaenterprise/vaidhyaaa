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

  await page.getByRole('button', { name: 'Reschedule request' }).click();
  await expect(player).toHaveCount(0);
  await expect(page.getByText('Simulated sample call', { exact: true })).toBeVisible();
});
