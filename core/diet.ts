import type { DietDay, DietKind, Meal } from './plan.ts';

export interface DietTotals { kcal: number; protein: number }
export const dietTotals = (meals: Meal[], kind: 'egg' | 'veg'): DietTotals =>
  meals.reduce((t, m) => ({ kcal: t.kcal + m[kind].kcal, protein: t.protein + m[kind].protein }), { kcal: 0, protein: 0 });


/** Meals ticked on one date, with the diet that was being followed that day. */
export interface MealDay { date: string; diet: DietKind; eaten: string[] }

export function toggleMeal(day: MealDay, name: string): MealDay {
  return { ...day, eaten: day.eaten.includes(name) ? day.eaten.filter((m) => m !== name) : [...day.eaten, name] };
}
export function eatenTotals(plan: DietDay, day: MealDay | null, diet: DietKind): { eaten: DietTotals; planned: DietTotals } {
  return { eaten: dietTotals(plan.meals.filter((m) => day?.eaten.includes(m.name)), diet), planned: dietTotals(plan.meals, diet) };
}
