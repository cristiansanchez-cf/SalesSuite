import { describe, expect, it } from 'vitest';
import { loyaltyParts, loyaltySteps, stampFrom } from './steps';
import { loyaltyPassSchema } from './schema';

describe('tarjeta de fidelidad', () => {
  it('seis pasos en dos diapositivas: consigue su tarjeta y vuelve', () => {
    expect(loyaltySteps(5, 'Chupito gratis').map((s) => s.key)).toEqual(['poster', 'landing', 'wallet', 'stamp', 'near', 'reward']);
    expect(loyaltyParts().map((p) => p.keys)).toEqual([['poster', 'landing', 'wallet'], ['stamp', 'near', 'reward']]);
  });
  it('el sello que entra deja siempre algo por hacer (3, 5 o 10)', () => {
    for (const n of [3, 5, 10]) { const f = stampFrom(n); expect(f).toBeGreaterThanOrEqual(1); expect(f + 1).toBeLessThan(n); }
  });
  it('solo 3, 5 o 10 sellos, como en la app', () => {
    expect(loyaltyPassSchema.safeParse({ title: 'x', stamps: 4 }).success).toBe(false);
    expect(loyaltyPassSchema.parse({ title: 'x' }).stamps).toBe(5);
  });
});
