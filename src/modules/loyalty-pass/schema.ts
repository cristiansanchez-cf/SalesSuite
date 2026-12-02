import { z } from 'zod';
import { LOYALTY_KEYS } from './steps';

/**
 * La tarjeta de fidelidad de Enjoy, en el móvil del cliente del local (diseños «Loyalty pass» del lienzo de Enjoy,
 * nov-2026): el cartel con su QR, la tarjeta en 10 segundos, en su Wallet, el sello en la barra, el aviso al pasar
 * cerca y el premio. Sin cifras de resultados: enseña cómo funciona, no promete visitas.
 */
export const loyaltyPassSchema = z.object({
  eyebrow: z.string().max(60).optional(),
  title: z.string().min(1).max(120),
  lede: z.string().max(300).optional(),
  /** Lo que se gana, como en la tarjeta («5 sellos = Chupito gratis»). */
  reward: z.string().min(1).max(30).default('Chupito gratis'),
  /** La segunda línea del titular de la tarjeta («Junta 5 sellos, …»). */
  win: z.string().min(1).max(60).default('llévate un chupito gratis'),
  /** Sellos para el premio: los que deja elegir la app (3, 5 o 10). */
  stamps: z.union([z.literal(3), z.literal(5), z.literal(10)]).default(5),
  cardName: z.string().min(1).max(30).default('Tarjeta del club'),
  /** Textos propios por paso (lo que hace su cliente y lo que significa para el local). Sin esto, los de siempre. */
  steps: z.array(z.object({
    key: z.enum(LOYALTY_KEYS),
    label: z.string().min(1).max(40).optional(),
    says: z.string().min(1).max(200),
    owner: z.string().max(200).optional(),
  })).min(1).max(6).optional(),
  ownerLabel: z.string().min(1).max(30).default('Para ti'),
  autoplay: z.boolean().default(true),
});

export type LoyaltyPassProps = z.infer<typeof loyaltyPassSchema>;
