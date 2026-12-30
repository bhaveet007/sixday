// Weights are always stored in kilograms. The unit only changes what is typed and shown.
export type Unit = 'kg' | 'lb';
const LB = 0.45359237;
export const toKg = (value: number, unit: Unit): number => (unit === 'kg' ? value : value * LB);
export const fromKg = (kg: number, unit: Unit): number => Math.round((unit === 'kg' ? kg : kg / LB) * 10) / 10;
export const weightText = (kg: number, unit: Unit): string => `${fromKg(kg, unit)} ${unit}`;
export const stepFor = (unit: Unit): number => (unit === 'kg' ? 2.5 : 5);
/** Next stop up or down on the plate steps: 21 kg goes to 22.5 or 20. */
export function stepWeight(value: number | null, dir: 1 | -1, unit: Unit): number | null {
  const s = stepFor(unit);
  if (value === null) return dir > 0 ? s : null;
  const next = dir > 0 ? (Math.floor(value / s + 1e-9) + 1) * s : (Math.ceil(value / s - 1e-9) - 1) * s;
  return next <= 0 ? null : next;
}
