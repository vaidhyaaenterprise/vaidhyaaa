import { describe, expect, it } from 'vitest';
import {
  normalizeWhatsAppRecipient,
  renderWhatsAppMessage,
  WHATSAPP_TEMPLATE_KEYS,
  WHATSAPP_ANNOUNCEMENT_CATEGORIES,
} from '../src/common/adapters/whatsapp-message-templates';

const appointment = {
  clinic_name: 'Care Clinic',
  patient_name: 'Rajan',
  doctor_name: 'Dr. Asha',
  appointment_id: 'appointment-1',
  appointment_start: '2026-12-01 09:30:00',
  previous_appointment_start: '2026-11-30 10:00:00',
};

describe('WhatsApp individual recipient normalization', () => {
  it.each([
    '9876543210',
    '+91 98765 43210',
    '00919876543210',
    '919876543210',
    '09876543210',
    '919876543210@s.whatsapp.net',
    '919876543210:12@s.whatsapp.net',
    '919876543210@c.us',
  ])('normalizes %s without duplicating the country code', (value) =>
    expect(normalizeWhatsAppRecipient(value)).toBe('919876543210'),
  );
  it('retains explicit international recipients and supports another configured country code', () => {
    expect(normalizeWhatsAppRecipient('+14155552671')).toBe('14155552671');
    expect(normalizeWhatsAppRecipient('4155552671', '1')).toBe('14155552671');
  });
  it.each([
    '',
    '123',
    'abcdefghij',
    '98765432ab',
    '++919876543210',
    '+019876543210',
    '91919876543210',
    '120363012345678@g.us',
    'status@broadcast',
    '12345@newsletter',
    '12345@lid',
    '919876543210@s.whatsapp.net@g.us',
    '9876543210,9876543211',
  ])('rejects invalid, grouped, or non-phone recipients: %s', (value) =>
    expect(() => normalizeWhatsAppRecipient(value)).toThrow(),
  );
});

describe('fixed WhatsApp notification templates', () => {
  it('allows exactly the approved transactional message types', () => {
    expect(WHATSAPP_TEMPLATE_KEYS).toEqual([
      'whatsapp.otp',
      'whatsapp.booking.patient',
      'whatsapp.booking.doctor',
      'whatsapp.booking.admin',
      'whatsapp.pending.doctor',
      'whatsapp.pending.admin',
      'whatsapp.confirmed.patient',
      'whatsapp.confirmed.doctor',
      'whatsapp.confirmed.admin',
      'whatsapp.reschedule.patient',
      'whatsapp.reschedule.doctor',
      'whatsapp.reschedule.admin',
      'whatsapp.cancel.patient',
      'whatsapp.cancel.doctor',
      'whatsapp.cancel.admin',
      'whatsapp.visited.doctor',
      'whatsapp.visited.admin',
      'whatsapp.missed_action.doctor',
      'whatsapp.missed_action.admin',
      'whatsapp.action_request.doctor',
      'whatsapp.action_request.admin',
      'whatsapp.reminder.patient',
      'whatsapp.digest.admin',
      'whatsapp.major_update',
    ]);
    expect(() => renderWhatsAppMessage('appointment.confirmed', appointment)).toThrow();
    expect(() => renderWhatsAppMessage('whatsapp.marketing', appointment)).toThrow();
  });

  it('renders OTP without including any caller-provided extra text', () => {
    expect(
      renderWhatsAppMessage('whatsapp.otp', { otp: '123456', message: 'Unexpected marketing' }),
    ).toBe('Your Vaidhyaa verification code is 123456. Do not share this code with anyone.');
    expect(() => renderWhatsAppMessage('whatsapp.otp', { otp: '12345<script>' })).toThrow();
  });

  it.each(['patient', 'doctor', 'admin'])(
    'renders only booking details for %s without claiming a confirmation or including clinical notes',
    (audience) => {
      const result = renderWhatsAppMessage(`whatsapp.booking.${audience}`, {
        ...appointment,
        reason: 'Private visit concern',
        examination_notes: 'Private examination',
        diagnosis: 'Private diagnosis',
      });
      expect(result).toContain(
        'Patient: Rajan\nDoctor: Dr. Asha\nWhen: 01/12/2026 at 09:30\nReference: appointment-1',
      );
      expect(result).not.toContain('Private');
      expect(result.toLowerCase()).not.toContain('confirmed');
    },
  );

  it.each([
    ['whatsapp.pending.admin', 'Appointment awaiting confirmation'],
    ['whatsapp.confirmed.doctor', 'Appointment confirmed'],
    ['whatsapp.visited.admin', 'Patient marked visited'],
    ['whatsapp.missed_action.doctor', 'Missed appointment action'],
  ])('renders the fixed staff appointment copy for %s', (templateKey, heading) => {
    const result = renderWhatsAppMessage(templateKey, {
      ...appointment,
      reason_for_visit: 'Private visit concern',
      diagnosis: 'Private diagnosis',
    });
    expect(result).toContain(heading);
    expect(result).toContain('Patient: Rajan');
    expect(result).not.toContain('Private');
  });

  it.each(['reschedule', 'cancel'])('renders a safe %s request notification', (requestType) => {
    const result = renderWhatsAppMessage('whatsapp.action_request.admin', {
      ...appointment,
      request_type: requestType,
      reason: 'Private request detail',
    });
    expect(result).toContain(`Appointment ${requestType} request`);
    expect(result).toContain('Review this request in the clinic portal.');
    expect(result).not.toContain('Private');
  });

  it('rejects an unsupported appointment request type', () => {
    expect(() =>
      renderWhatsAppMessage('whatsapp.action_request.admin', {
        ...appointment,
        request_type: 'change_doctor',
      }),
    ).toThrow();
  });

  it.each(['reschedule', 'cancel'])(
    'includes the actual action reason for %s and never substitutes a clinical visit reason',
    (action) => {
      const result = renderWhatsAppMessage(`whatsapp.${action}.patient`, {
        ...appointment,
        reason: 'Doctor is unavailable',
        reason_for_visit: 'Private visit concern',
      });
      expect(result).toContain('Reason: Doctor is unavailable');
      expect(result).not.toContain('Private');
      expect(
        renderWhatsAppMessage(`whatsapp.${action}.patient`, {
          ...appointment,
          reason_for_visit: 'Private visit concern',
        }),
      ).toContain('Reason: Not provided');
      if (action === 'reschedule') expect(result).toContain('Previous: 30/11/2026 at 10:00');
    },
  );

  it('prefers the event producer’s clinic-local date/time display values', () => {
    expect(
      renderWhatsAppMessage('whatsapp.booking.patient', {
        ...appointment,
        appointment_start: '2026-12-01T04:00:00Z',
        date: '2026-12-01',
        time: '09:30',
      }),
    ).toContain('When: 01/12/2026 at 09:30');
  });

  it('accepts the full reason length allowed by the reschedule API', () => {
    const reason = 'a'.repeat(1000);
    expect(
      renderWhatsAppMessage('whatsapp.reschedule.patient', { ...appointment, reason }),
    ).toContain(`Reason: ${reason}`);
  });

  it.each([1, 24])('renders the %s-hour patient reminder', (hours) => {
    const result = renderWhatsAppMessage('whatsapp.reminder.patient', {
      ...appointment,
      reminder_hours: hours,
    });
    expect(result).toContain('Upcoming appointment reminder');
    expect(result).toContain('01/12/2026 at 09:30');
    expect(result).not.toContain(`in ${hours} hour`);
  });
  it('rejects additional reminder intervals', () => {
    expect(() =>
      renderWhatsAppMessage('whatsapp.reminder.patient', { ...appointment, reminder_hours: 2 }),
    ).toThrow();
  });

  it('reports only operational digest totals and never estimates revenue from fees', () => {
    const result = renderWhatsAppMessage('whatsapp.digest.admin', {
      clinic_name: 'Care Clinic',
      report_date: '2026-12-01',
      bookings: 10,
      cancellations: 2,
      pending_approvals: 3,
      revenue: 5000,
      revenue_text: 'INR 5000',
      currency: 'INR',
    });
    expect(result).toContain(
      'Bookings: 10\nCancellations: 2\nRevenue: Not recorded\nPending approvals: 3',
    );
    expect(result).not.toContain('5000');
  });

  it.each(WHATSAPP_ANNOUNCEMENT_CATEGORIES)(
    'renders the approved %s announcement category',
    (category) => {
      expect(
        renderWhatsAppMessage('whatsapp.major_update', {
          clinic_name: 'Care Clinic',
          announcement_category: category,
          title: 'Important update',
          message: 'A scheduled update is planned.',
        }),
      ).toBe('Care Clinic\nImportant update\nA scheduled update is planned.');
    },
  );
  it.each(['promotion', 'marketing', 'birthday'])(
    'rejects an extra announcement category: %s',
    (category) => {
      expect(() =>
        renderWhatsAppMessage('whatsapp.major_update', {
          clinic_name: 'Care Clinic',
          announcement_category: category,
          title: 'Offer',
          message: 'Unexpected content',
        }),
      ).toThrow();
    },
  );
});
