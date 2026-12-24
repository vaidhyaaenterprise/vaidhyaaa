import type { FastifyRequest } from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import type { ApiEnv } from '@vaidya/config';
import type { DatabaseService, Repositories } from '@vaidya/db';
import type { MessagingProvider } from '@vaidya/shared';
import { AppointmentStatusVerificationService } from '../src/modules/sarvam-tools/appointment-status-verification.service';
import { SarvamToolsController } from '../src/modules/sarvam-tools/sarvam-tools.controller';

const clinicId = '00000000-0000-4000-8000-000000000001';
const sessionId = '00000000-0000-4000-8000-000000000002';
const otherSessionId = '00000000-0000-4000-8000-000000000003';
const challengeId = '00000000-0000-4000-8000-000000000004';
const callerPhone = '+919000000001';
const bookedPhone = '9000000002';
const payload = { clinic_id: clinicId, phone: bookedPhone };
const request = (interactionId?: string) =>
  ({
    headers: interactionId ? { 'x-sarvam-interaction-id': interactionId } : {},
  }) as FastifyRequest;
const currentCall = request('current-call');

function setup() {
  type ChallengeInput = Parameters<Repositories['auth']['issueBoundOtpChallenge']>[0];
  const issueBoundOtpChallenge = vi.fn(async (_input: ChallengeInput) => ({
    challenge: { id: challengeId },
    retryAfterMs: 0,
  }));
  const consumeOtpChallenge = vi
    .fn()
    .mockResolvedValueOnce([{ id: challengeId }])
    .mockResolvedValue([]);
  const rejectOtpChallengeAttempt = vi.fn().mockResolvedValue([]);
  const findActiveOtpChallenge = vi.fn(async () => {
    const issued = issueBoundOtpChallenge.mock.lastCall?.[0];
    return issued ? [{ id: challengeId, ...issued }] : [];
  });
  const auth = {
    issueBoundOtpChallenge,
    findActiveOtpChallenge,
    consumeOtpChallenge,
    rejectOtpChallengeAttempt,
    invalidateOtpChallenge: vi.fn(),
  };
  const sendWhatsApp = vi.fn<MessagingProvider['sendWhatsApp']>().mockResolvedValue({
    providerMessageId: 'test-message-id',
  });
  const claimApiRequest = vi.fn().mockResolvedValue(true);
  const statusVerification = new AppointmentStatusVerificationService(
    { auth } as unknown as Repositories,
    { claimApiRequest } as unknown as DatabaseService,
    { EVOLUTION_ENABLED: true, JWT_SECRET: 'test-key' } as ApiEnv,
    { sendWhatsApp } as unknown as MessagingProvider,
  );
  const appointment = {
    id: 'test-appointment',
    doctorId: 'test-doctor',
    clinicServiceId: 'test-service',
    patientName: 'Test patient',
    patientPhone: `+91${bookedPhone}`,
    reasonForVisit: 'Private visit reason',
    appointmentStart: '2027-01-05 09:30:00',
    status: 'confirmed',
  };
  const listAppointmentCandidates = vi.fn().mockResolvedValue([{ appointment_id: appointment.id }]);
  const controller = Object.assign(Object.create(SarvamToolsController.prototype), {
    statusVerification,
    repos: {
      clinics: { findClinicById: vi.fn().mockResolvedValue([{ id: clinicId }]) },
      conversationSessions: {
        findBySarvamInteractionId: vi.fn(async (id: string, interaction: string) =>
          id === clinicId && ['current-call', 'other-call'].includes(interaction)
            ? [
                {
                  id: interaction === 'current-call' ? sessionId : otherSessionId,
                  channel: 'voice_call',
                  status: 'active',
                  verifiedCallerPhone: callerPhone,
                  createdAt: new Date(),
                },
              ]
            : [],
        ),
      },
      appointmentLifecycle: {
        findAppointmentById: vi.fn().mockResolvedValue([appointment]),
      },
      doctors: { findDoctorById: vi.fn().mockResolvedValue([{ name: 'Dr. Test' }]) },
    },
    appointmentLookup: { listAppointmentCandidates },
  }) as SarvamToolsController;
  return { controller, auth, sendWhatsApp, claimApiRequest, listAppointmentCandidates };
}

describe('Sarvam appointment status for a different phone', () => {
  it('uses a single-use code for the booked phone and keeps the result read-only', async () => {
    const { controller, auth, sendWhatsApp, listAppointmentCandidates } = setup();
    expect(await controller.getAppointmentStatus(payload, currentCall)).toEqual({
      error: 'verified_call_required',
      found: false,
    });
    expect(await controller.requestAppointmentStatusCode(payload, currentCall)).toEqual({
      error: '',
      challengeId,
    });
    const [message] = sendWhatsApp.mock.lastCall!;
    expect(message).toMatchObject({
      recipient: `+91${bookedPhone}`,
      templateKey: 'whatsapp.otp',
      payload: { otp: expect.stringMatching(/^\d{6}$/), purpose: 'appointment status' },
    });
    const code = message.payload.otp as string;
    expect(auth.issueBoundOtpChallenge.mock.lastCall?.[0]).toMatchObject({
      purpose: `appointment_status:${sessionId}`,
      identifier: expect.stringMatching(/^[a-f0-9]{64}$/),
      otpHash: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    const verify = { ...payload, challenge_id: challengeId, otp: code };

    const denied = { found: false, error: 'invalid_or_expired_code' };
    expect(await controller.verifyAppointmentStatusCode(verify, request('other-call'))).toEqual(
      denied,
    );
    expect(
      await controller.verifyAppointmentStatusCode({ ...verify, phone: callerPhone }, currentCall),
    ).toEqual(denied);
    const wrongCode = code === '000000' ? '111111' : '000000';
    expect(
      await controller.verifyAppointmentStatusCode({ ...verify, otp: wrongCode }, currentCall),
    ).toEqual(denied);
    expect(auth.rejectOtpChallengeAttempt).toHaveBeenCalledWith(
      challengeId,
      `appointment_status:${sessionId}`,
    );
    expect(listAppointmentCandidates).not.toHaveBeenCalled();

    expect(
      await controller.verifyAppointmentStatusCode(
        {
          ...verify,
          phone: `+91${bookedPhone}`,
        },
        currentCall,
      ),
    ).toEqual({
      found: true,
      error: '',
      status: 'confirmed',
      statusDisplay: 'confirmed',
      patientName: 'Test patient',
      doctorName: 'Dr. Test',
      dateDisplay: 'Tuesday, January 5',
      timeText: '9:30 in the morning',
    });
    expect(await controller.verifyAppointmentStatusCode(verify, currentCall)).toEqual(denied);
    expect(listAppointmentCandidates).toHaveBeenCalledTimes(1);
    expect(listAppointmentCandidates).toHaveBeenCalledWith(
      clinicId,
      expect.arrayContaining([bookedPhone, `91${bookedPhone}`]),
    );
  });

  it('requires a verified call and checks the durable send windows before issuing a code', async () => {
    const { controller, auth, sendWhatsApp, claimApiRequest } = setup();
    expect(await controller.requestAppointmentStatusCode(payload, request())).toEqual({
      error: 'verified_call_required',
      challengeId: '',
    });
    expect(claimApiRequest).not.toHaveBeenCalled();

    claimApiRequest.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(await controller.requestAppointmentStatusCode(payload, currentCall)).toEqual({
      error: 'verification_rate_limited',
      challengeId: '',
    });
    expect(claimApiRequest).toHaveBeenNthCalledWith(
      1,
      expect.stringMatching(/^[a-f0-9]{64}$/),
      60_000,
    );
    expect(claimApiRequest).toHaveBeenNthCalledWith(
      2,
      expect.stringMatching(/^[a-f0-9]{64}$/),
      300_000,
    );
    expect(auth.issueBoundOtpChallenge).not.toHaveBeenCalled();
    expect(sendWhatsApp).not.toHaveBeenCalled();
  });
});
