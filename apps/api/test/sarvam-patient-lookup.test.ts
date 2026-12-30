import { describe, expect, it, vi } from 'vitest';
import type { FastifyRequest } from 'fastify';
import { Test } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { ApiEnv } from '@vaidya/config';
import { ADAPTER_TOKENS } from '@vaidya/shared';
import { SarvamToolsController } from '../src/modules/sarvam-tools/sarvam-tools.controller';
import { patientLookupPhoneVariants, verifiedCallerPhoneVariants } from '../src/common/verified-caller';
import { ApiResponseInterceptor } from '../src/common/interceptors/api-response.interceptor';
import { API_ENV } from '../src/config/api-config.module';
import { DATABASE_CONNECTION } from '../src/modules/database/database.module';
import { SlotService } from '../src/modules/slots/slot.service';
import { SlotHoldService } from '../src/modules/slots/slot-hold.service';
import { BookingAppointmentService } from '../src/modules/booking/booking-appointment.service';
import { KnowledgeSearchService } from '../src/modules/knowledge/knowledge-search.service';
import { AppointmentLookupService } from '../src/modules/patient-action/appointment-lookup.service';
import { StaffNotificationService } from '../src/modules/patient-action/staff-notification.service';

const clinicId = '00000000-0000-0000-0000-000000000001';
const clinic = { id: clinicId, name: 'Test clinic', active: true };
const sessionId = '00000000-0000-4000-8000-000000000002';
const serviceKey = 'general_consultation';
const request = { headers: {} } as FastifyRequest;
const query = {
  clinic_id: clinicId,
  session_id: sessionId,
  phone: '9876543210',
  service_key: serviceKey,
};

function callerSessionRepository() {
  return {
    findById: vi.fn().mockResolvedValue([
      {
        id: sessionId,
        channel: 'voice_call',
        status: 'active',
        verifiedCallerPhone: '+919876543210',
        createdAt: new Date(),
      },
    ]),
  };
}

function setup() {
  const patients = {
    listNamesByPhoneAndService: vi.fn().mockResolvedValue([]),
    findLatestDoctorByPhoneNameAndService: vi.fn().mockResolvedValue([]),
    upsertByPhone: vi.fn(),
  };
  const controller = Object.create(SarvamToolsController.prototype) as SarvamToolsController;
  Object.defineProperty(controller, 'repos', {
    value: {
      clinics: { findClinicById: vi.fn().mockResolvedValue([clinic]) },
      patients,
      conversationSessions: callerSessionRepository(),
    },
  });
  return { controller, patients };
}

describe('Sarvam patient identity lookups', () => {
  it('returns all matching names as one comma-separated scalar without a data wrapper', async () => {
    const { controller, patients } = setup();
    patients.listNamesByPhoneAndService.mockResolvedValue([
      { patientName: 'Latha' },
      { patientName: 'Rajan Kumar' },
    ]);
    expect(await controller.getPatientNames(query, request)).toEqual({
      success: true,
      found: true,
      error: '',
      patientNamesText: 'Latha, Rajan Kumar',
      patientCount: 2,
    });
    expect(patients.listNamesByPhoneAndService).toHaveBeenCalledWith({
      clinicId,
      serviceKey,
      phoneVariants: ['9876543210', '919876543210', '00919876543210', '09876543210'],
    });
    expect(patients.upsertByPhone).not.toHaveBeenCalled();
  });

  it('clears the saved name text and count when there is no match', async () => {
    expect(await setup().controller.getPatientNames(query, request)).toEqual({
      success: true,
      found: false,
      error: '',
      patientNamesText: '',
      patientCount: 0,
    });
  });

  it('requires a verified call before returning patient details', async () => {
    const { controller, patients } = setup();
    const input = { ...query, session_id: '' };
    expect(await controller.getPatientNames(input, request)).toMatchObject({
      error: 'verified_call_required',
      patientNamesText: '',
    });
    expect(
      await controller.getPatientDoctor({ ...input, patient_name: 'Rajan' }, request),
    ).toMatchObject({ error: 'verified_call_required', doctorId: '' });
    expect(patients.listNamesByPhoneAndService).not.toHaveBeenCalled();
    expect(patients.findLatestDoctorByPhoneNameAndService).not.toHaveBeenCalled();
  });

  it.each([
    [{ clinic_id: '' }, 'clinic_id_required'],
    [{ clinic_id: 'not-a-uuid' }, 'invalid_clinic_id'],
    [{ phone: '' }, 'phone_required'],
    [{ phone: '123' }, 'invalid_phone'],
    [{ phone: 'Call 9876543210' }, 'invalid_phone'],
    [{ service_key: '' }, 'service_key_required'],
    [{ service_key: 's'.repeat(101) }, 'invalid_service_key'],
  ])('rejects invalid inputs before looking up any patient: %j', async (override, error) => {
    const { controller, patients } = setup();
    const input = { ...query, ...override, patient_name: 'Rajan' };
    expect(await controller.getPatientNames(input, request)).toMatchObject({
      success: false,
      found: false,
      error,
      patientNamesText: '',
      patientCount: 0,
    });
    expect(await controller.getPatientDoctor(input, request)).toMatchObject({
      success: false,
      found: false,
      error,
      patientName: '',
      doctorId: '',
      doctorName: '',
    });
    expect(patients.listNamesByPhoneAndService).not.toHaveBeenCalled();
    expect(patients.findLatestDoctorByPhoneNameAndService).not.toHaveBeenCalled();
  });

  it('resolves the selected patient by an exact case- and whitespace-normalized name', async () => {
    const { controller, patients } = setup();
    patients.findLatestDoctorByPhoneNameAndService.mockResolvedValue([
      { patientName: 'Rajan Kumar', doctorId: 'doctor-a', doctorName: 'Asha' },
    ]);
    expect(
      await controller.getPatientDoctor({ ...query, patient_name: '  RAJAN   Kumar  ' }, request),
    ).toEqual({
      success: true,
      found: true,
      error: '',
      patientName: 'Rajan Kumar',
      doctorId: 'doctor-a',
      doctorName: 'Asha',
    });
    expect(patients.findLatestDoctorByPhoneNameAndService).toHaveBeenCalledWith({
      clinicId,
      serviceKey,
      phoneVariants: expect.any(Array),
      normalizedName: 'rajan kumar',
    });
    expect(patients.upsertByPhone).not.toHaveBeenCalled();
  });

  it.each([
    ['', 'patient_name_required'],
    ['p'.repeat(201), 'invalid_patient_name'],
    ['Rajan\u0000', 'invalid_patient_name'],
  ])('requires a valid selected patient name: %s', async (name, error) => {
    const { controller, patients } = setup();
    expect(await controller.getPatientDoctor({ ...query, patient_name: name }, request)).toEqual({
      success: false,
      found: false,
      error,
      patientName: '',
      doctorId: '',
      doctorName: '',
    });
    expect(patients.findLatestDoctorByPhoneNameAndService).not.toHaveBeenCalled();
  });

  it('clears all saved doctor fields when there is no matching patient/service record', async () => {
    expect(
      await setup().controller.getPatientDoctor({ ...query, patient_name: 'Rajan' }, request),
    ).toEqual({
      success: true,
      found: false,
      error: '',
      patientName: '',
      doctorId: '',
      doctorName: '',
    });
  });

  it('does not invent a doctor or reuse an older selection if the latest doctor is missing', async () => {
    const { controller, patients } = setup();
    patients.findLatestDoctorByPhoneNameAndService.mockResolvedValue([
      { patientName: 'Rajan', doctorId: null, doctorName: null },
    ]);
    expect(await controller.getPatientDoctor({ ...query, patient_name: 'Rajan' }, request)).toEqual(
      {
        success: false,
        found: false,
        error: 'doctor_not_found',
        patientName: '',
        doctorId: '',
        doctorName: '',
      },
    );
  });
});

describe('patient phone identity matching', () => {
  it('honors the expiration of a verified voice session', () => {
    expect(verifiedCallerPhoneVariants({
      channel: 'voice_call',
      status: 'active',
      createdAt: new Date(),
      expiresAt: new Date(Date.now() - 1),
      verifiedCallerPhone: '+919876543210',
    })).toBeNull();
  });
  it.each(['9876543210', '+91 98765 43210', '00919876543210', '09876543210', '(98765) 43210'])(
    'uses the same Indian phone variants for %s',
    (phone) => {
      expect(patientLookupPhoneVariants(phone)).toEqual([
        '9876543210',
        '919876543210',
        '00919876543210',
        '09876543210',
      ]);
    },
  );
  it('never matches a foreign number solely by its last ten digits', () => {
    expect(patientLookupPhoneVariants('+449876543210')).toEqual(['449876543210', '00449876543210']);
  });
  it.each([
    '',
    '123',
    '9876543210 ext 1',
    '+91 98765 43210, 9876543211',
    '%9876543210%',
    '++919876543210',
  ])('rejects malformed or partial phone lookup %s', (phone) => {
    expect(patientLookupPhoneVariants(phone)).toBeNull();
  });
});

it('serves caller lookups with a Sarvam interaction header and flat, private replies', async () => {
  const interactionId = '20261224/9f1c2a7e-4b3d-4e8a-a1f0-6c2d9b7e5a14';
  const callerPhone = '+919876543210';
  const session = {
    id: sessionId,
    clinicId,
    channel: 'voice_call',
    status: 'active',
    verifiedCallerPhone: callerPhone,
    createdAt: new Date(),
  };
  const listAppointmentCandidates = vi.fn().mockResolvedValue([]);
  const findPassedTodayAppointmentByPhone = vi.fn().mockResolvedValue([]);
  const getOrCreateSarvamCall = vi.fn().mockResolvedValue(session);
  const findBySarvamInteractionId = vi.fn().mockImplementation(async (id, interaction) =>
    id === clinicId && interaction === interactionId ? [session] : [],
  );
  const moduleRef = await Test.createTestingModule({
    controllers: [SarvamToolsController],
    providers: [
      { provide: DATABASE_CONNECTION, useValue: { db: {} } },
      ...[
        SlotService,
        SlotHoldService,
        BookingAppointmentService,
        KnowledgeSearchService,
        StaffNotificationService,
        ADAPTER_TOKENS.ServiceRouterAdapter,
      ].map((provide) => ({ provide, useValue: {} })),
      { provide: AppointmentLookupService, useValue: { listAppointmentCandidates } },
      { provide: API_ENV, useValue: { INTEGRATION_API_TOKEN: process.env.INTEGRATION_API_TOKEN } },
    ],
  }).compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  app.setGlobalPrefix('v1');
  app.useGlobalInterceptors(
    new ApiResponseInterceptor({ DEBUG_API: false } as ApiEnv, new Reflector()),
  );
  const controller = app.get(SarvamToolsController);
  Object.defineProperty(controller, 'repos', {
    value: {
      clinics: {
        findClinicById: vi.fn().mockResolvedValue([clinic]),
        findClinicByAgentNumber: vi.fn().mockResolvedValue([clinic]),
      },
      slots: { listClinicHours: vi.fn().mockResolvedValue([]) },
      appointmentLifecycle: { findPassedTodayAppointmentByPhone },
      doctors: { findDoctorById: vi.fn().mockResolvedValue([{ name: 'Dr. Asha' }]) },
      conversationSessions: {
        ...callerSessionRepository(),
        create: vi.fn().mockImplementation(async (row) => [row]),
        getOrCreateSarvamCall,
        findBySarvamInteractionId,
      },
      patients: {
        listNamesByPhoneAndService: vi.fn().mockResolvedValue([{ patientName: 'Rajan' }]),
        findLatestDoctorByPhoneNameAndService: vi
          .fn()
          .mockResolvedValue([{ patientName: 'Rajan', doctorId: 'doctor-a', doctorName: 'Asha' }]),
      },
    },
  });
  try {
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    const headers = { 'x-api-key': process.env.INTEGRATION_API_TOKEN! };
    const callHeaders = { ...headers, 'x-sarvam-interaction-id': interactionId };
    const resolveParams = new URLSearchParams({
      clinic_phone: '+914400000001',
      caller_phone: callerPhone,
    });
    const resolved = await app.inject({
      headers: callHeaders,
      method: 'GET',
      url: `/v1/api/tools/clinic-by-phone?${resolveParams}`,
    });
    expect(resolved.statusCode).toBe(200);
    expect(resolved.json()).toMatchObject({
      found: true,
      clinicId,
      sessionId,
      callerPhoneVerified: true,
      callerPhone: '9876543210',
    });
    expect(getOrCreateSarvamCall).toHaveBeenCalledWith(clinicId, interactionId, callerPhone);

    for (const [parameter, input, expected] of [
      ['caller_number', '08925434407', '8925434407'],
      ['caller_phone', '8925434407', '8925434407'],
      ['caller_phone', '+449876543210', '+449876543210'],
      ['caller_phone', '123', ''],
    ] as const) {
      const params = new URLSearchParams({ clinic_phone: '+914400000001', [parameter]: input });
      const response = await app.inject({
        headers,
        method: 'GET',
        url: `/v1/api/tools/clinic-by-phone?${params}`,
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        found: true,
        callerPhoneVerified: Boolean(expected),
        callerPhone: expected,
      });
    }

    const statusParams = new URLSearchParams({ clinic_id: clinicId, phone: query.phone });
    const statusUrl = `/v1/api/tools/appointment-status?${statusParams}`;
    // Only clinic_id + phone are needed: no Interaction ID header or session_id.
    const status = await app.inject({ headers, method: 'GET', url: statusUrl });
    expect(status.statusCode).toBe(200);
    expect(status.headers['cache-control']).toBe('no-store, private');
    expect(status.json()).toEqual({ found: false, error: 'no_appointment_found' });
    expect(listAppointmentCandidates).toHaveBeenCalledWith(
      clinicId,
      expect.arrayContaining([query.phone]),
    );
    expect(findPassedTodayAppointmentByPhone).toHaveBeenCalledWith(
      clinicId,
      expect.arrayContaining([query.phone]),
    );

    findPassedTodayAppointmentByPhone.mockResolvedValueOnce([
      {
        id: '00000000-0000-4000-8000-000000000009',
        status: 'confirmed',
        doctorId: 'doctor-a',
        patientName: 'Rajan',
        appointmentStart: '2026-12-25 09:30:00',
      },
    ]);
    const passed = await app.inject({ headers, method: 'GET', url: statusUrl });
    expect(passed.json()).toMatchObject({
      found: false,
      error: 'appointment_time_passed',
      doctorName: 'Dr. Asha',
      patientName: 'Rajan',
      time: '09:30',
    });

    statusParams.set('phone', '123');
    const invalid = await app.inject({
      headers,
      method: 'GET',
      url: `/v1/api/tools/appointment-status?${statusParams}`,
    });
    expect(invalid.json()).toEqual({ found: false, error: 'invalid_phone' });

    const params = new URLSearchParams({ ...query, patient_name: 'Rajan' });
    for (const [route, expected] of [
      ['patient-names', { patientNamesText: 'Rajan', patientCount: 1 }],
      ['patient-doctor', { patientName: 'Rajan', doctorId: 'doctor-a', doctorName: 'Asha' }],
    ] as const) {
      const response = await app.inject({
        headers,
        method: 'GET',
        url: `/v1/api/tools/${route}?${params}`,
      });
      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store, private');
      expect(response.json()).toEqual({ success: true, found: true, error: '', ...expected });
    }
  } finally {
    await app.close();
  }
});
