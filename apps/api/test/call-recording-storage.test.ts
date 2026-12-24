import { describe, expect, it, vi } from 'vitest';
import type { ObjectStorageProvider } from '@vaidya/shared';

import { CallRecordingStorageService } from '../src/modules/voice/call-recording-storage.service';

const clinicId = '00000000-0000-0000-0000-000000000001';
const callId = '00000000-0000-0000-0000-000000000002';
const key = `recordings/${clinicId}/${callId}/capture/audio.mp3`;

function setup() {
  const storage = {
    put: vi.fn().mockResolvedValue({ key }),
    getSignedUrl: vi.fn().mockResolvedValue('https://media.example.test/audio.mp3'),
  };
  const service = new CallRecordingStorageService(storage as unknown as ObjectStorageProvider);
  return { service, storage };
}

describe('Managed call recordings', () => {
  it.each(['capture/audio.mp3', key])('stores and signs a recording within the call scope (%s)', async (storageKey) => {
    const { service, storage } = setup();
    await expect(service.storeRecordingMetadata({ clinicId, callId, storageKey, contentType: 'audio/mpeg' }))
      .resolves.toMatchObject({ storageKey: key });
    expect(storage.put).toHaveBeenCalledWith(expect.objectContaining({ key }));
    expect(storage.getSignedUrl).toHaveBeenCalledWith(key, 3600);
  });

  it('rejects a key owned by a different call before touching storage', async () => {
    const { service, storage } = setup();
    const otherCallId = '00000000-0000-0000-0000-000000000003';
    await expect(service.storeRecordingMetadata({
      clinicId, callId, contentType: 'audio/mpeg',
      storageKey: `recordings/${clinicId}/${otherCallId}/audio.mp3`,
    })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(storage.put).not.toHaveBeenCalled();
    expect(storage.getSignedUrl).not.toHaveBeenCalled();
  });
});
