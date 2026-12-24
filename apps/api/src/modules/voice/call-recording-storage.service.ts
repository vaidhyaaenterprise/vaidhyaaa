import { Inject, Injectable } from '@nestjs/common';

import {
  ADAPTER_TOKENS,
  type CallRecordingMetadataInput,
  type CallRecordingMetadataResult,
  type CallRecordingStorage,
  type ObjectStorageProvider,
} from '@vaidya/shared';

import { managedCallRecordingKey } from '../../common/call-recording-key';

@Injectable()
export class CallRecordingStorageService implements CallRecordingStorage {
  constructor(
    @Inject(ADAPTER_TOKENS.ObjectStorageProvider)
    private readonly objectStorage: ObjectStorageProvider,
  ) {}

  async storeRecordingMetadata(input: CallRecordingMetadataInput): Promise<CallRecordingMetadataResult> {
    const key = managedCallRecordingKey(input.storageKey, input.clinicId, input.callId);

    await this.objectStorage.put({
      key,
      body: Buffer.from(''),
      contentType: input.contentType,
    });

    const recordingUrl = await this.objectStorage.getSignedUrl(key, 3600);
    return { storageKey: key, recordingUrl };
  }
}
