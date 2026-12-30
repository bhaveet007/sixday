// Calendar days are kept as local 'YYYY-MM-DD' text. Arithmetic goes through UTC so that
// clock changes never add or lose a day.
const DAY = 86_400_000;
const pad = (n: number): string => String(n).padStart(2, '0');

export const localDay = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const toUtc = (day: string): number => Date.parse(`${day}T00:00:00Z`);
export const isDay = (x: unknown): x is string =>
  typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x) && Number.isFinite(toUtc(x)) && new Date(toUtc(x)).toISOString().slice(0, 10) === x;
export const addDays = (day: string, n: number): string => new Date(toUtc(day) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string): number => Math.round((toUtc(b) - toUtc(a)) / DAY);
/** 0 is Monday. */
export const weekdayOf = (day: string): number => (new Date(toUtc(day)).getUTCDay() + 6) % 7;
export const mondayOf = (day: string): string => addDays(day, -weekdayOf(day));

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const shortDate = (day: string): string => `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1] ?? ''}`;
export const longDate = (day: string): string => `${shortDate(day)} ${day.slice(0, 4)}`;
/** Spreadsheet day numbers count from 30 December 1899. */
export const fromSerial = (n: number): string => addDays('1899-12-30', Math.floor(n));
