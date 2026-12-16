import { AppError } from '@vaidya/shared';

function recordingPrefix(clinicId: string, callId: string) {
  return `recordings/${clinicId}/${callId}/`;
}

export function isManagedCallRecordingKey(key: string, clinicId: string, callId: string) {
  const prefix = recordingPrefix(clinicId, callId);
  if (!key.startsWith(prefix) || /[\\%?#\p{Cc}]/u.test(key)) return false;
  return key.slice(prefix.length).split('/').every((part) => part.length > 0 && part !== '.' && part !== '..');
}

export function managedCallRecordingKey(key: string, clinicId: string, callId: string) {
  const scopedKey = key.startsWith('recordings/') ? key : `${recordingPrefix(clinicId, callId)}${key}`;
  if (!isManagedCallRecordingKey(scopedKey, clinicId, callId)) {
    throw new AppError('VALIDATION_ERROR', 'Recording storage key does not belong to this call.');
  }
  return scopedKey;
}
