import { describe, expect, it } from 'vitest';
import {
  APPOINTMENT_STATUS_OTP_PURPOSE,
  normalizeWhatsAppRecipient,
  renderWhatsAppMessage,
  WHATSAPP_TEMPLATE_KEYS,
  WHATSAPP_ANNOUNCEMENT_CATEGORIES,
} from '../src/common/adapters/whatsapp-message-templates';

const appointment = {
  clinic_name: 'Care Clinic',
  clinic_address: '12 Lake Road, Chennai, Tamil Nadu, 600097',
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
      'whatsapp.reschedule_rejected.patient',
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

  it('identifies the appointment status code and its permitted use', () => {
    expect(
      renderWhatsAppMessage('whatsapp.otp', {
        otp: '012345',
        purpose: APPOINTMENT_STATUS_OTP_PURPOSE,
      }),
    ).toBe(
      'Your Vaidhyaa appointment status code is 012345. Use it only on the clinic call you approved. Ignore this message if you did not request the code.',
    );
  });

  it('matches the requested patient confirmation format without exposing the booking ID', () => {
    expect(renderWhatsAppMessage('whatsapp.confirmed.patient', appointment)).toBe(
      'Hi Rajan, your appointment with Dr. Asha in Care Clinic is confirmed for 01/12/2026 at 09:30 at 12 Lake Road, Chennai, Tamil Nadu, 600097.',
    );
  });

  it.each([
    [
      'whatsapp.booking.patient',
      'Hi Rajan, your appointment request with Dr. Asha in Care Clinic for 01/12/2026 at 09:30 at 12 Lake Road, Chennai, Tamil Nadu, 600097 has been received and is awaiting clinic confirmation.',
    ],
    [
      'whatsapp.pending.doctor',
      'Hi Dr. Asha, the appointment request for Rajan at Care Clinic for 01/12/2026 at 09:30 at 12 Lake Road, Chennai, Tamil Nadu, 600097 is awaiting clinic confirmation.',
    ],
    [
      'whatsapp.pending.admin',
      'Hi Admin, the appointment request for Rajan with Dr. Asha at Care Clinic for 01/12/2026 at 09:30 at 12 Lake Road, Chennai, Tamil Nadu, 600097 is awaiting clinic confirmation.',
    ],
    [
      'whatsapp.confirmed.doctor',
      'Hi Dr. Asha, the appointment for Rajan at Care Clinic is confirmed for 01/12/2026 at 09:30 at 12 Lake Road, Chennai, Tamil Nadu, 600097.',
    ],
    [
      'whatsapp.confirmed.admin',
      'Hi Admin, the appointment for Rajan with Dr. Asha at Care Clinic is confirmed for 01/12/2026 at 09:30 at 12 Lake Road, Chennai, Tamil Nadu, 600097.',
    ],
    [
      'whatsapp.reschedule.patient',
      'Hi Rajan, your appointment with Dr. Asha in Care Clinic has been rescheduled to 01/12/2026 at 09:30 at 12 Lake Road, Chennai, Tamil Nadu, 600097.',
    ],
    [
      'whatsapp.reschedule.doctor',
      'Hi Dr. Asha, the appointment for Rajan at Care Clinic has been rescheduled to 01/12/2026 at 09:30 at 12 Lake Road, Chennai, Tamil Nadu, 600097.',
    ],
    [
      'whatsapp.reschedule.admin',
      'Hi Admin, the appointment for Rajan with Dr. Asha at Care Clinic has been rescheduled to 01/12/2026 at 09:30 at 12 Lake Road, Chennai, Tamil Nadu, 600097.',
    ],
    [
      'whatsapp.reschedule_rejected.patient',
      'Hi Rajan, your request to reschedule your appointment with Dr. Asha in Care Clinic, originally scheduled for 01/12/2026 at 09:30, was declined. Please contact the clinic if you need a different time.',
    ],
    [
      'whatsapp.cancel.patient',
      'Hi Rajan, your appointment with Dr. Asha in Care Clinic scheduled for 01/12/2026 at 09:30 at 12 Lake Road, Chennai, Tamil Nadu, 600097 has been cancelled.',
    ],
    [
      'whatsapp.cancel.doctor',
      'Hi Dr. Asha, the appointment for Rajan at Care Clinic scheduled for 01/12/2026 at 09:30 at 12 Lake Road, Chennai, Tamil Nadu, 600097 has been cancelled.',
    ],
    [
      'whatsapp.cancel.admin',
      'Hi Admin, the appointment for Rajan with Dr. Asha at Care Clinic scheduled for 01/12/2026 at 09:30 at 12 Lake Road, Chennai, Tamil Nadu, 600097 has been cancelled.',
    ],
    [
      'whatsapp.visited.doctor',
      'Hi Dr. Asha, the appointment for Rajan at Care Clinic on 01/12/2026 at 09:30 at 12 Lake Road, Chennai, Tamil Nadu, 600097 has been marked as visited.',
    ],
    [
      'whatsapp.visited.admin',
      'Hi Admin, the appointment for Rajan with Dr. Asha at Care Clinic on 01/12/2026 at 09:30 at 12 Lake Road, Chennai, Tamil Nadu, 600097 has been marked as visited.',
    ],
    [
      'whatsapp.missed_action.doctor',
      'Hi Dr. Asha, the appointment request for Rajan at Care Clinic for 01/12/2026 at 09:30 at 12 Lake Road, Chennai, Tamil Nadu, 600097 still needs review. Please review it in the clinic portal.',
    ],
    [
      'whatsapp.missed_action.admin',
      'Hi Admin, the appointment request for Rajan with Dr. Asha at Care Clinic for 01/12/2026 at 09:30 at 12 Lake Road, Chennai, Tamil Nadu, 600097 still needs review. Please review it in the clinic portal.',
    ],
  ])('uses the action-specific message for %s', (key, expected) => {
    const result = renderWhatsAppMessage(key, { ...appointment, reason: 'Doctor is unavailable' });
    expect(result.split('\n')[0]).toBe(expected);
    expect(result).not.toContain(appointment.appointment_id);
    expect(result).not.toContain('Dr. Dr.');
  });

  it.each(['patient', 'doctor', 'admin'])(
    'uses confirmed copy for an older queued %s booking after the clinic confirms it',
    (role) => {
      const result = renderWhatsAppMessage(`whatsapp.booking.${role}`, {
        ...appointment,
        booking_status: 'confirmed',
      });
      expect(result).toContain('is confirmed for 01/12/2026 at 09:30');
      expect(result).not.toContain('awaiting');
    },
  );

  it.each([undefined, null, '', ' \n '])(
    'asks the patient to contact the clinic when its saved address is %s',
    (address) => {
      const result = renderWhatsAppMessage('whatsapp.confirmed.patient', {
        ...appointment,
        clinic_address: address,
      });
      expect(result).toBe(
        'Hi Rajan, your appointment with Dr. Asha in Care Clinic is confirmed for 01/12/2026 at 09:30.\nLocation: Please contact the clinic for the address.',
      );
    },
  );

  it('normalizes a multiline saved address into the appointment sentence', () => {
    expect(
      renderWhatsAppMessage('whatsapp.confirmed.patient', {
        ...appointment,
        clinic_address: '12 Lake Road,\n Chennai,\t600097',
      }),
    ).toContain('at 12 Lake Road, Chennai, 600097.');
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
      expect(result).toContain('01/12/2026 at 09:30 at 12 Lake Road, Chennai, Tamil Nadu, 600097');
      expect(result).not.toContain(appointment.appointment_id);
      expect(result).toContain('awaiting clinic confirmation');
      expect(result).not.toContain('Private');
      expect(result.toLowerCase()).not.toContain('confirmed');
    },
  );

  it.each([
    ['whatsapp.pending.admin', 'is awaiting clinic confirmation.'],
    ['whatsapp.confirmed.doctor', 'is confirmed for'],
    ['whatsapp.visited.admin', 'has been marked as visited.'],
    ['whatsapp.missed_action.doctor', 'still needs review.'],
  ])('renders the fixed staff appointment copy for %s', (templateKey, copy) => {
    const result = renderWhatsAppMessage(templateKey, {
      ...appointment,
      reason_for_visit: 'Private visit concern',
      diagnosis: 'Private diagnosis',
    });
    expect(result).toContain(copy);
    expect(result).toContain('for Rajan');
    expect(result).not.toContain('Private');
  });

  it.each(['reschedule', 'cancel'])('renders a safe %s request notification', (requestType) => {
    const result = renderWhatsAppMessage('whatsapp.action_request.admin', {
      ...appointment,
      request_type: requestType,
      reason: 'Private request detail',
    });
    expect(result).toContain(
      `a ${requestType === 'cancel' ? 'cancellation' : 'reschedule'} request has been received`,
    );
    expect(result).toContain('Please review it in the clinic portal.');
    expect(result).not.toContain('has been rescheduled');
    expect(result).not.toContain('has been cancelled');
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

  it.each(['reschedule', 'cancel'])('ignores action and visit reasons in %s messages', (action) => {
    const key = `whatsapp.${action}.patient`;
    const result = renderWhatsAppMessage(key, {
      ...appointment,
      reason: 'Doctor is unavailable',
      reason_for_visit: 'Private visit concern',
    });
    expect(result).toBe(renderWhatsAppMessage(key, appointment));
    expect(result).not.toContain('Doctor is unavailable');
    expect(result).not.toContain('Private visit concern');
    expect(result).not.toContain('No reason was provided.');
    if (action === 'reschedule')
      expect(result).toContain('Previous appointment: 30/11/2026 at 10:00');
  });

  it('prefers the event producer’s clinic-local date/time display values', () => {
    expect(
      renderWhatsAppMessage('whatsapp.booking.patient', {
        ...appointment,
        appointment_start: '2026-12-01T04:00:00Z',
        date: '2026-12-01',
        time: '09:30',
      }),
    ).toContain('for 01/12/2026 at 09:30');
  });

  it.each([3, 24])('renders the %s-hour patient reminder', (hours) => {
    const result = renderWhatsAppMessage('whatsapp.reminder.patient', {
      ...appointment,
      reminder_hours: hours,
    });
    expect(result).toContain(
      'Hi Rajan, this is a reminder that your appointment with Dr. Asha in Care Clinic is scheduled for',
    );
    expect(result).toContain('01/12/2026 at 09:30');
    expect(result).not.toContain(`in ${hours} hour`);
  });
  it.each([1, 2])('rejects a %s-hour reminder', (hours) => {
    expect(() =>
      renderWhatsAppMessage('whatsapp.reminder.patient', { ...appointment, reminder_hours: hours }),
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
    'rejects the disabled app-update template for category %s',
    (category) => {
      expect(() =>
        renderWhatsAppMessage('whatsapp.major_update', {
          clinic_name: 'Care Clinic',
          announcement_category: category,
          title: 'Important update',
          message: 'A scheduled update is planned.',
        }),
      ).toThrow('This WhatsApp notification type is not supported.');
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
