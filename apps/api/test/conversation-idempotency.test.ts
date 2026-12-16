import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import type { Repositories } from '@vaidya/db';

import { ConversationService } from '../src/modules/conversation/conversation.service';

const clinicId = 'test-clinic';
const input = { idempotency_key: 'message-request-1', message_text: 'What are your hours?' };

function setup(storedSessionId: string) {
  const cached = {
    session: { id: storedSessionId, clinic_id: clinicId },
    patient_message: { message_text: input.message_text },
    assistant_message: { message_text: 'The clinic opens at 9 AM.' },
  };
  const repositories = {
    conversationSessions: {
      findBySessionId: vi
        .fn()
        .mockImplementation(async (id: string) => [{ id, clinicId, channel: 'web' }]),
    },
    messageIdempotency: {
      findByKey: vi.fn().mockResolvedValue([
        {
          sessionId: storedSessionId,
          requestHash: createHash('sha256').update(JSON.stringify(input)).digest('hex'),
          responseJson: cached,
        },
      ]),
      create: vi.fn(),
    },
  };
  const lock = { acquire: vi.fn().mockResolvedValue(true), release: vi.fn() };
  const dependencies = [{ db: {} }, {}, {}, {}, {}, lock, {}] as unknown as ConstructorParameters<
    typeof ConversationService
  >;
  const service = new ConversationService(...dependencies);
  (service as unknown as { repos: Repositories }).repos = repositories as unknown as Repositories;
  return { cached, lock, repositories, service };
}

describe('Conversation request retries', () => {
  it('replays the stored response for the same conversation', async () => {
    const { cached, repositories, service } = setup('session-1');
    await expect(service.sendMessage('session-1', input, [clinicId])).resolves.toEqual(cached);
    expect(repositories.messageIdempotency.create).not.toHaveBeenCalled();
  });

  it('returns a conflict when another conversation already owns the request key', async () => {
    const { lock, repositories, service } = setup('session-1');
    await expect(service.sendMessage('session-2', input, [clinicId])).rejects.toMatchObject({
      code: 'IDEMPOTENCY_CONFLICT',
    });
    expect(repositories.messageIdempotency.create).not.toHaveBeenCalled();
    expect(lock.release).toHaveBeenCalledOnce();
  });

  it('enforces the integration clinic scope before looking up a cached response', async () => {
    const { repositories, service } = setup('session-1');
    await expect(service.sendMessage('session-1', input, ['other-clinic'])).rejects.toMatchObject({
      status: 403,
    });
    expect(repositories.messageIdempotency.findByKey).not.toHaveBeenCalled();
  });
});
