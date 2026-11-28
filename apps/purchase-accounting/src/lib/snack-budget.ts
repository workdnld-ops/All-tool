import type { MonthlySnackBudget } from '../types';

export const DEFAULT_SNACK_BUDGET_PER_PERSON = 150;

export function validSnackBudgetRate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 &&
    value <= 1000000 && Math.abs(value * 100 - Math.round(value * 100)) < 0.000001;
}

export function calculateSnackBudget(text: string, perPerson: number, updatedAt = new Date().toISOString()): MonthlySnackBudget {
  if (!validSnackBudgetRate(perPerson)) throw new Error('每人預算須為 0 至 1,000,000 元，最多兩位小數');
  const employeeCount = new Set(text.split(/\t|\r?\n/).map(name => name.trim()).filter(Boolean)).size;
  if (!employeeCount) throw new Error('沒有讀取到同仁名單');
  const totalCents = employeeCount * Math.round(perPerson * 100);
  const neihuCents = Math.round(totalCents / 3);
  return {
    employeeCount, perPerson, total: totalCents / 100,
    neihu: neihuCents / 100, ruiguang: (totalCents - neihuCents) / 100, updatedAt,
  };
}
