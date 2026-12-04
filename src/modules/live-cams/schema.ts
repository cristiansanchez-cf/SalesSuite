import { z } from 'zod';
import { LIVE_CAM_KEYS } from './steps';

const url = z.string().refine((u) => /^(https:\/\/|\/)/.test(u), 'https o ruta absoluta');

/**
 * El directo desde los móviles en la pantalla grande (Enjoy, «Live cams»): la pantalla, el móvil del asistente y la
 * ventana de realización, sincronizados paso a paso. Es un módulo nuevo sobre la plataforma: `badge` y `note` lo dicen
 * (no se vende como «ya lo tenemos»).
 */
export const liveCamsSchema = z.object({
  eyebrow: z.string().max(60).optional(),
  title: z.string().min(1).max(120),
  lede: z.string().max(300).optional(),
  /** Etiqueta visible junto al título (p. ej. «Módulo nuevo»). Vacía = sin etiqueta. */
  badge: z.string().max(40).default(''),
  /** Lo que sale arriba de la pantalla grande (el nombre del evento). */
  eventName: z.string().min(1).max(40).default('Convención anual'),
  /** Nombres de quienes salen en pantalla (los cuatro primeros) y en la cola. */
  people: z.array(z.string().min(1).max(40)).min(4).max(10).default(['Marta · Ventas Sevilla', 'Jordi · Finanzas', 'Lucía · Marketing', 'Pablo · IT Madrid', 'Ana · Personas', 'Carlos · Operaciones']),
  /** Cuántas cámaras a la vez en el ejemplo (1 a 4). */
  cams: z.number().int().min(1).max(4).default(3),
  /** Fotos para simular las cámaras (verticales o no: se recortan). Sin fotos, siluetas. */
  photos: z.array(url).max(6).default([]),
  qrImage: url.optional(),
  steps: z.array(z.object({
    key: z.enum(LIVE_CAM_KEYS), label: z.string().min(1).max(40).optional(), says: z.string().min(1).max(240), owner: z.string().max(200).optional(),
  })).max(6).optional(),
  ownerLabel: z.string().min(1).max(30).default('Para vosotros'),
  /** Una línea al pie (p. ej. cómo se activa: ensayo técnico, técnico en sala, plan B). */
  note: z.string().max(300).optional(),
  autoplay: z.boolean().default(true),
});
export type LiveCamsProps = z.infer<typeof liveCamsSchema>;
