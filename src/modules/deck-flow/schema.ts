import { z } from 'zod';

/**
 * La receta (docs/DECKS.md): los canales que llevan al centro (p. ej. locales, red de DJs, festivales con marca), cada
 * uno con su recorrido en pasos y, si tiene, cómo se reparte el dinero. Se mueve solo hasta que alguien toca un canal.
 * `next` = fase 2 (se ve, discontinuo, sin recorrido animado).
 */
export const deckFlowSchema = z.object({
  eyebrow: z.string().max(60).optional(),
  title: z.string().min(1).max(140),
  lede: z.string().max(320).optional(),
  hub: z.object({ label: z.string().min(1).max(30), text: z.string().max(120).optional() }),
  lanes: z.array(z.object({
    label: z.string().min(1).max(40),
    who: z.string().max(80).optional(),
    text: z.string().max(320).optional(),
    /** El recorrido de este canal, en pasos cortos (se encienden uno detrás de otro). */
    steps: z.array(z.string().min(1).max(90)).max(5).default([]),
    /** Cómo se reparte (p. ej. un acuerdo con marca 70/30). Los porcentajes suman 100. */
    split: z.object({
      label: z.string().min(1).max(60),
      parts: z.array(z.object({ label: z.string().min(1).max(30), percent: z.number().min(0).max(100), tone: z.enum(['primary', 'accent', 'muted']).optional() })).min(2).max(4),
      note: z.string().max(160).optional(),
    }).optional(),
    /** Lo que deja (una línea: «500 € por evento + 30 % del acuerdo con marca»). */
    money: z.string().max(90).optional(),
    state: z.enum(['now', 'next']).default('now'),
    tag: z.string().max(30).optional(),
  })).min(1).max(5),
  note: z.string().max(240).optional(),
});
export type DeckFlowProps = z.infer<typeof deckFlowSchema>;
