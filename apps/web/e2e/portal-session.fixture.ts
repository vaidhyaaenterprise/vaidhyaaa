import type { Page, Request } from '@playwright/test';

const COOKIE = 'test_portal_session';

export function setPortalCookie(session: string) {
  return {
    'set-cookie': `${COOKIE}=${session}; Path=/; HttpOnly; SameSite=Lax${session ? '' : '; Max-Age=0'}`,
  };
}

export async function getPortalCookie(request: Request): Promise<string | undefined> {
  const cookies = await request.headerValue('cookie');
  return cookies
    ?.split('; ')
    .find((entry) => entry.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);
}

export async function seedPortalCookie(page: Page, session: string) {
  await page.context().addCookies([
    {
      name: COOKIE,
      value: session,
      url: process.env.WEB_BASE_URL ?? 'http://localhost:3001',
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
}

export async function storageHasAuth(page: Page) {
  return page.evaluate(() =>
    [
      'vaidya_dev_auth',
      'vaidya_access_token',
      'vaidya_shared_auth_session_v1',
      'vaidhyaa_tab_session_id',
    ].some((key) => sessionStorage.getItem(key) !== null || localStorage.getItem(key) !== null),
  );
}
