import { CALL_HISTORY_RETENTION_DAYS } from '@vaidya/shared';
import { isManagedCallRecordingKey } from './call-recording-key';

export type CallRecordingRetention = {
  createdAt: Date;
  startedAt: Date | null;
  recordingDeletedAt: Date | null;
  recordingExpiresAt: Date | null;
};

export function isCallRecordingAvailable(
  call: CallRecordingRetention,
  now: Date,
  retentionDays: number,
) {
  if (call.recordingDeletedAt) return false;
  const occurredAt = Math.min(call.startedAt?.getTime() ?? Infinity, call.createdAt.getTime());
  const expiresAt = call.recordingExpiresAt?.getTime() ?? occurredAt + retentionDays * 86_400_000;
  const historyExpiresAt = occurredAt + CALL_HISTORY_RETENTION_DAYS * 86_400_000;
  return now.getTime() < Math.min(expiresAt, historyExpiresAt);
}

export function canExposeCallRecording(
  call: CallRecordingRetention & { id: string; clinicId: string; recordingStorageKey: string | null },
  now: Date,
  retentionDays: number,
) {
  return isCallRecordingAvailable(call, now, retentionDays) &&
    (!call.recordingStorageKey || isManagedCallRecordingKey(call.recordingStorageKey, call.clinicId, call.id));
}
