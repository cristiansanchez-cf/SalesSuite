import { z } from 'zod';

/**
 * El modelo por paquetes (docs/DECKS.md): el cliente se monta lo suyo y el total se suma solo. Los paquetes se encienden
 * uno a uno al verse (y se pueden quitar y poner); uno gratis cuenta como gratis, no desaparece. Debajo, las reglas que
 * hacen el modelo (p. ej. «si un mes no puede con todo, se queda con dos»).
 */
export const deckModelSchema = z.object({
  eyebrow: z.string().max(60).optional(),
  title: z.string().min(1).max(140),
  lede: z.string().max(320).optional(),
  packages: z.array(z.object({
    name: z.string().min(1).max(40),
    price: z.number().min(0).max(1_000_000),
    includes: z.string().max(160).optional(),
    /** Gratis de entrada (cuenta 0 en el total y lo dice). */
    free: z.boolean().default(false),
    /** Lo que pasa si es gratis o la letra pequeña del paquete (una línea). */
    note: z.string().max(160).optional(),
    tag: z.string().max(24).optional(),
  })).min(1).max(8),
  /** Qué es cada precio («al mes, por local»). */
  unit: z.string().max(40).default('al mes'),
  totalLabel: z.string().max(60).default('Con todo'),
  freeLabel: z.string().max(20).default('Gratis'),
  rules: z.array(z.object({ title: z.string().min(1).max(60), text: z.string().max(260).optional() })).max(4).default([]),
  callout: z.string().max(320).optional(),
  currency: z.string().length(3).default('EUR'),
});
export type DeckModelProps = z.infer<typeof deckModelSchema>;
