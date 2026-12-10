import { afterAll, describe, expect, it } from 'vitest';
import { closeDatabaseConnection, createDatabaseConnection } from '../src/client';
import { PatientsRepository } from '../src/repositories/patients.repository';

const connection = createDatabaseConnection('postgresql://postgres:postgres@localhost:5432/test');
const repository = new PatientsRepository(connection.db);
const input = {
  clinicId: '00000000-0000-0000-0000-000000000001',
  serviceKey: 'general_consultation',
  phoneVariants: ['9876543210', '919876543210'],
};
afterAll(() => closeDatabaseConnection(connection));

describe('Sarvam patient lookup queries', () => {
  it('deduplicates by normalized full name within the phone, service and clinic', () => {
    const { sql, params } = repository.listNamesByPhoneAndService(input).toSQL();
    expect(sql).toContain(
      'select distinct on (lower(regexp_replace(btrim("appointment_requests"."patient_name")',
    );
    expect(sql).toContain('"appointment_requests"."clinic_id" =');
    expect(sql).toContain('"clinics"."id" = "appointment_requests"."clinic_id"');
    expect(sql).toContain(
      `"appointment_requests"."appointment_start" < date_trunc('day', current_timestamp at time zone "clinics"."timezone")`,
    );
    expect(sql).toContain('"clinic_services"."clinic_id" = "appointment_requests"."clinic_id"');
    expect(sql).toContain('"clinic_services"."id" = "appointment_requests"."clinic_service_id"');
    expect(sql).toContain('"patients"."clinic_id" = "appointment_requests"."clinic_id"');
    expect(sql).toContain('"clinic_services"."service_key" =');
    expect(sql).toContain(
      'regexp_replace(coalesce(nullif(btrim("appointment_requests"."patient_phone"), \'\'), "patients"."normalized_phone", "patients"."phone"), \'[^0-9]\', \'\', \'g\') in',
    );
    expect(sql).not.toContain('ilike');
    expect(sql).not.toContain('"status"');
    expect(sql).not.toContain(' limit ');
    expect(sql).not.toContain('"appointment_requests"."appointment_start" <=');
    expect(params).toContain(input.clinicId);
    expect(params).toContain(input.serviceKey);
    expect(params).toEqual(expect.arrayContaining(input.phoneVariants));
  });

  it('chooses the latest appointment for the exact full name with tenant-scoped doctor lookup', () => {
    const { sql, params } = repository
      .findLatestDoctorByPhoneNameAndService({
        ...input,
        normalizedName: 'rajan kumar',
      })
      .toSQL();
    expect(sql).toContain('"doctors"."clinic_id" = "appointment_requests"."clinic_id"');
    expect(sql).toContain('"clinics"."id" = "appointment_requests"."clinic_id"');
    expect(sql).toContain(
      `"appointment_requests"."appointment_start" < date_trunc('day', current_timestamp at time zone "clinics"."timezone")`,
    );
    expect(sql).toContain('"doctors"."id" = "appointment_requests"."doctor_id"');
    expect(sql).toContain('"clinic_services"."clinic_id" = "appointment_requests"."clinic_id"');
    expect(sql).toContain(
      "lower(regexp_replace(btrim(\"appointment_requests\".\"patient_name\"), '[[:space:]]+', ' ', 'g')) =",
    );
    expect(sql).toContain(
      'order by "appointment_requests"."appointment_start" desc, "appointment_requests"."created_at" desc, "appointment_requests"."id" desc limit',
    );
    expect(sql).not.toContain('ilike');
    expect(sql).not.toContain('"doctors"."created_at"');
    expect(params).toEqual(
      expect.arrayContaining([
        input.clinicId,
        input.serviceKey,
        ...input.phoneVariants,
        'rajan kumar',
      ]),
    );
    expect(params.at(-1)).toBe(1);
  });
});
