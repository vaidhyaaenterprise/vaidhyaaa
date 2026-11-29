const notificationRows = [
  ['Login, phone verification, password reset', 'User', 'OTP code'],
  ['Booking created', 'Patient', 'Doctor, date, time, clinic and booking ID'],
  ['Booking created', 'Doctor', 'New appointment alert'],
  ['Booking created', 'Clinic admins', 'Patient, doctor, date and time'],
  ['Reschedule or cancellation', 'Patient, doctor and clinic admins', 'Updated details and reason'],
  ['Appointment reminder', 'Patient', '24 hours and 1 hour before the appointment'],
  [
    'Daily digest · 08:00 IST',
    'Clinic admins',
    'Bookings, cancellations, revenue and pending approvals',
  ],
  [
    'Major app updates',
    'Opted-in portal users',
    'Releases, features, policy changes, maintenance and downtime',
  ],
];

export function NotificationSettings() {
  return (
    <section
      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
      aria-labelledby="notification-policy-heading"
    >
      <h3 id="notification-policy-heading" className="text-lg font-bold text-slate-900">
        WhatsApp notifications
      </h3>
      <p className="mt-2 text-sm text-slate-500">
        Automatic messages for your clinic. Email verification stays enabled.
      </p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
              <th className="py-2 pr-4">When</th>
              <th className="py-2 pr-4">Who</th>
              <th className="py-2">Message</th>
            </tr>
          </thead>
          <tbody>
            {notificationRows.map(([trigger, recipient, content]) => (
              <tr
                key={`${trigger}:${recipient}`}
                className="border-b border-slate-100 align-top last:border-0"
              >
                <th scope="row" className="py-3 pr-4 font-semibold text-slate-800">
                  {trigger}
                </th>
                <td className="py-3 pr-4 text-slate-600">{recipient}</td>
                <td className="py-3 text-slate-600">{content}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Patients receive updates about their appointments. Choose app announcement preferences in
        “Your WhatsApp app updates”. Revenue shows “Not recorded” until payment records are
        available.
      </p>
    </section>
  );
}
