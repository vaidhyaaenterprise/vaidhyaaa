import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const html = readFileSync(
  resolve(process.cwd(), '../api/dev/conversation-console.html'),
  'utf8',
);

function consolePage() {
  document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
  // Exercise the actual local-only console script with its rendered DOM.
  const script = document.querySelector('script')!.textContent!;
  const functions = new Function(
    'fetch',
    `${script}\nreturn { api, appendChat, appendSystemToChat, renderDebug };`,
  )(fetchMock) as {
    api: (path: string) => Promise<unknown>;
    appendChat: (kind: string, title: string, body: string, meta?: string) => void;
    appendSystemToChat: (title: string, payload: unknown) => void;
    renderDebug: (payload: unknown) => void;
  };
  return { ...functions, fetchMock };
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('local conversation console integration credentials', () => {
  it('sends only the manually entered header and does not persist the token', async () => {
    const store = vi.spyOn(Storage.prototype, 'setItem');
    const page = consolePage();
    const tokenInput = document.getElementById('integrationToken') as HTMLInputElement;
    expect(tokenInput.type).toBe('password');
    expect(tokenInput.value).toBe('');
    tokenInput.value = 'operator-entered-integration-token';
    (document.getElementById('apiBase') as HTMLInputElement).value = 'https://api.example.test';
    await page.api('/v1/conversations');
    expect(page.fetchMock).toHaveBeenCalledWith('https://api.example.test/v1/conversations', {
      headers: { 'Content-Type': 'application/json', 'X-API-Key': tokenInput.value },
    });
    expect(store).not.toHaveBeenCalled();
  });

  it('renders messages and provider debug as text so they cannot read the credential input', () => {
    const page = consolePage();
    const injection =
      '<img src=x onerror="window.stolen=document.getElementById(\'integrationToken\').value">';
    page.appendChat('patient', injection, injection, injection);
    page.appendSystemToChat(injection, { detail: injection });
    page.renderDebug({ detail: injection });
    expect(
      document.querySelectorAll(
        '#chatLog img, #chatLog script, #debugPanel img, #debugPanel script',
      ),
    ).toHaveLength(0);
    expect(document.getElementById('chatLog')!.textContent).toContain(injection);
    expect(JSON.parse(document.getElementById('debugPanel')!.textContent!).detail).toBe(injection);
  });
});
