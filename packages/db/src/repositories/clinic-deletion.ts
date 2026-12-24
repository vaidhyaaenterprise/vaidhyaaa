import { sql, type SQLWrapper } from 'drizzle-orm';

import { clinics } from '../schema/tables/clinics';

export function clinicNotDeleted(clinicId: SQLWrapper | string) {
  return sql<boolean>`NOT EXISTS (
    SELECT 1 FROM ${clinics}
    WHERE ${clinics.id} = ${clinicId} AND ${clinics.deletedAt} IS NOT NULL
  )`;
}
