export const DEFAULT_CLINIC_TIMEZONE = 'Asia/Kolkata';

/** A calendar date and wall clock without a UTC offset, as stored by PostgreSQL. */
export const CLINIC_LOCAL_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;
