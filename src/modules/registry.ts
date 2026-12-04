import type { z } from 'zod';
import { heroPitchSchema } from './hero-pitch/schema';
import { tabsShowcaseSchema } from './tabs-showcase/schema';
import { pricingCardSchema } from './pricing-card/schema';
import { packagesOfferSchema } from './packages-offer/schema';
import { liveScreenSchema } from './live-screen/schema';
import { phoneTourSchema } from './phone-tour/schema';
import { problemSolutionSchema } from './problem-solution/schema';
import { caseStudySchema } from './case-study/schema';
import { costMathSchema, hasFigures } from './cost-math/schema';
import { mediaStripSchema } from './media-strip/schema';
import { appStepsSchema } from './app-steps/schema';
import { centerConsoleSchema } from './center-console/schema';
import { sealShowcaseSchema } from './seal-showcase/schema';
import { siteVerifySchema } from './site-verify/schema';
import { partsFor } from './phone-tour/steps';
import { loyaltyPassSchema } from './loyalty-pass/schema';
import { loyaltyParts } from './loyalty-pass/steps';
import { liveCamsSchema } from './live-cams/schema';
import { liveCamParts } from './live-cams/steps';
import { deckCoverSchema } from './deck-cover/schema';
import { deckSlideSchema } from './deck-slide/schema';
import { deckStatsSchema } from './deck-stats/schema';
import { deckTeamSchema } from './deck-team/schema';
import { deckTimelineSchema } from './deck-timeline/schema';
import { deckMathSchema } from './deck-math/schema';
import { deckContactSchema } from './deck-contact/schema';
import { deckCasesSchema } from './deck-cases/schema';
import { deckCycleSchema } from './deck-cycle/schema';
import { deckFunnelSchema } from './deck-funnel/schema';
import { deckMatrixSchema } from './deck-matrix/schema';
import { deckCalcSchema } from './deck-calc/schema';
import { deckFlowSchema } from './deck-flow/schema';
import { deckModelSchema } from './deck-model/schema';
import type { ModuleContext } from './types';

/**
 * Registry build-time: block_type → { schema de props, componente (lazy) }.
 * Añadir un módulo = carpeta nueva + una entrada aquí + filas module/module_version (ver docs/MODULE_AUTHORING.md).
 */
export const REGISTRY = {
  'hero-pitch': {
    label: 'Hero (portada)',
    schema: heroPitchSchema,
    example: { eyebrow: 'Propuesta para {company}', title: 'Tu titular aquí', rotatingWords: [], subtitle: 'Subtítulo.', ctas: [], stats: [] },
    load: () => import('./hero-pitch/Component.astro'),
  },
  'tabs-showcase': {
    label: 'Pestañas con mock animado',
    schema: tabsShowcaseSchema,
    example: { title: 'Servicios', tabs: [{ label: 'Servicio', title: 'Título del servicio', body: 'Descripción.', bullets: ['Ventaja'] }] },
    load: () => import('./tabs-showcase/Component.astro'),
  },
  'pricing-card': {
    label: 'Tarjeta de precio',
    schema: pricingCardSchema,
    example: { title: 'Propuesta para {company}', features: ['Incluido'] },
    load: () => import('./pricing-card/Component.astro'),
  },
  'packages-offer': {
    label: 'Paquetes (lo que se propone)',
    schema: packagesOfferSchema,
    example: { title: 'Lo que te proponemos para {company}', packages: [{ key: 'ejemplo', name: 'Paquete', includes: ['Incluido'], price: 25, free: false }], total: 25, listTotal: 25 },
    load: () => import('./packages-offer/Component.astro'),
  },
  'live-screen': {
    label: 'Pantalla en vivo (interactiva)',
    schema: liveScreenSchema,
    example: { title: 'Así se ve en tu local', scenes: [{ scene: 'club.idle', label: 'Reclamo', says: 'Lo que se ve la mayor parte de la noche: el QR.' }] },
    load: () => import('./live-screen/Component.astro'),
  },
  'phone-tour': {
    label: 'Móvil del invitado (recorrido)',
    schema: phoneTourSchema,
    example: { title: 'Así lo vive cada invitado' },
    load: () => import('./phone-tour/Component.astro'),
    // En presentación, una diapositiva por trozo del recorrido (no un recorrido de 8 pasos en una).
    parts: (props: Record<string, unknown>, ctx: ModuleContext) => partsFor(ctx.media, '', Number(props.price ?? 2), props.parts as never, props.djName !== '').map((part) => ({ part })),
  },
  'loyalty-pass': {
    label: 'Tarjeta de fidelidad (móvil del cliente)',
    schema: loyaltyPassSchema,
    example: { title: 'Que vuelvan: su tarjeta de sellos' },
    load: () => import('./loyalty-pass/Component.astro'),
    // En presentación, dos diapositivas: «Consigue su tarjeta» y «Y vuelve».
    parts: () => loyaltyParts().map((part) => ({ part })),
  },
  'live-cams': {
    label: 'Directo desde los móviles (pantalla grande)',
    schema: liveCamsSchema,
    example: { title: 'El público, en la pantalla grande' },
    load: () => import('./live-cams/Component.astro'),
    // En presentación, dos diapositivas: lo que hace cada asistente y lo que pasa en la sala.
    parts: () => liveCamParts().map((part) => ({ part })),
  },
  'problem-solution': {
    label: 'Problema → solución',
    schema: problemSolutionSchema,
    example: { title: 'Lo que te pasa hoy', cards: [{ problem: 'Lo que le pasa hoy al cliente.', solution: 'Lo que cambia.' }] },
    load: () => import('./problem-solution/Component.astro'),
  },
  'case-study': {
    label: 'Caso real',
    schema: caseStudySchema,
    example: { title: 'Lo que le pasó a…', client: 'Cliente', body: 'Qué pasó, con su permiso.' },
    load: () => import('./case-study/Component.astro'),
  },
  'cost-math': {
    label: 'Lo que ya te cuesta',
    schema: costMathSchema,
    example: { title: 'Lo que ya te cuesta' },
    load: () => import('./cost-math/Component.astro'),
    // Sin cifras del cliente no hay diapositiva (nunca se inventa una).
    hidden: (props: Record<string, unknown>) => !hasFigures(props as never),
  },
  'media-strip': {
    label: 'En directo (fotos y vídeos reales)',
    schema: mediaStripSchema,
    example: { title: 'En directo', items: [{ src: '/demo/foto.webp', alt: 'El producto funcionando en un local' }] },
    load: () => import('./media-strip/Component.astro'),
  },
  'app-steps': {
    label: 'Pasos con la app (móvil con la pantalla real)',
    schema: appStepsSchema,
    example: { title: 'Tu centro, en minutos', cards: [{ icon: 'qr', title: 'Un QR único', body: 'Lo imprimes y lo pones en el barco.' }], screens: [{ screen: 'center-qr' }] },
    load: () => import('./app-steps/Component.astro'),
  },
  'center-console': {
    label: 'Consola del centro (escritorio, interactiva)',
    schema: centerConsoleSchema,
    example: { title: 'Tu centro, en una pantalla', views: [{ view: 'today', label: 'Hoy', says: 'Las salidas del día y quién viene.' }] },
    load: () => import('./center-console/Component.astro'),
  },
  'seal-showcase': {
    label: 'Sello en la página (certificación)',
    schema: sealShowcaseSchema,
    example: { title: 'El sello, en tu página', seal: { src: '/favicon.svg', alt: 'Sello' }, rules: [] },
    load: () => import('./seal-showcase/Component.astro'),
  },
  'site-verify': {
    label: 'Su web con el sello (verificación)',
    schema: siteVerifySchema,
    example: { title: 'Así se vería el sello en {company}', page: { claims: [{ text: 'Una afirmación de su página', evidence: 'Declaración autorizada · Reglamento (UE) 432/2012' }] } },
    load: () => import('./site-verify/Component.astro'),
  },
  // Decks de inversión (docs/DECKS.md): sus bloques son solo de los decks (module.purpose = 'deck').
  'deck-cover': {
    label: 'Deck: portada',
    schema: deckCoverSchema,
    example: { eyebrow: 'Para {company}', title: 'Tu empresa', tagline: 'Qué hacéis y para quién, en una frase.', round: 'Ronda pre-semilla · 2027' },
    load: () => import('./deck-cover/Component.astro'),
  },
  'deck-slide': {
    label: 'Deck: diapositiva con puntos',
    schema: deckSlideSchema,
    example: { title: 'El problema', bullets: ['Lo que le pasa a tu cliente hoy', 'Por qué importa'] },
    load: () => import('./deck-slide/Component.astro'),
  },
  'deck-stats': {
    label: 'Deck: cifras (mercado, tracción, ronda)',
    schema: deckStatsSchema,
    example: { title: 'Mercado', stats: [{ value: '1.000 M€', label: 'TAM' }], breakdownTitle: 'Uso de los fondos', breakdown: [{ label: 'Producto', percent: 50 }] },
    load: () => import('./deck-stats/Component.astro'),
  },
  'deck-team': {
    label: 'Deck: equipo',
    schema: deckTeamSchema,
    example: { title: 'El equipo', people: [{ name: 'Nombre Apellido', role: 'CEO', bio: 'Por qué tú' }] },
    load: () => import('./deck-team/Component.astro'),
  },
  'deck-timeline': {
    label: 'Deck: la oportunidad (hitos en el tiempo)',
    schema: deckTimelineSchema,
    example: { title: 'El modelo funciona. *La ronda acelera.*', steps: [{ when: 'Hoy', value: '20', label: 'clientes' }, { when: 'Final de año', value: '50', label: 'clientes', highlight: true }] },
    load: () => import('./deck-timeline/Component.astro'),
  },
  'deck-math': {
    label: 'Deck: por qué entrar ahora (cuenta, salidas, escenarios)',
    schema: deckMathSchema,
    example: { title: 'Por qué entrar *ahora.*', equation: { terms: [{ label: 'Inviertes', value: '50.000€' }, { label: 'Te devuelven', value: '25.000€', tone: 'accent' }, { label: 'Riesgo real', value: '25.000€', tone: 'primary' }] } },
    load: () => import('./deck-math/Component.astro'),
  },
  'deck-contact': {
    label: 'Deck: cierre y contacto',
    schema: deckContactSchema,
    example: { title: '¿Quieres *entrar?*', people: [{ role: 'CEO', name: 'Nombre Apellido', contact: 'hola@tuempresa.com' }] },
    load: () => import('./deck-contact/Component.astro'),
  },
  'deck-cases': {
    label: 'Deck: acuerdos cerrados (con foto)',
    schema: deckCasesSchema,
    example: { title: 'Lo que *hemos cerrado.*', items: [{ status: 'Cerrado', title: 'Nombre del acuerdo', text: 'Qué es y por qué importa.' }] },
    load: () => import('./deck-cases/Component.astro'),
  },
  'deck-cycle': {
    label: 'Deck: el ciclo del producto (clicable, con el estado de cada pilar)',
    schema: deckCycleSchema,
    example: { title: 'Una plataforma. *Todo el ciclo.*', steps: [{ label: 'Descubrir', pillars: [1] }, { label: 'Reservar', pillars: [2] }], pillars: [{ title: 'Marketplace', state: 'available' }, { title: 'Reservas', state: 'building' }] },
    load: () => import('./deck-cycle/Component.astro'),
  },
  'deck-funnel': {
    label: 'Deck: embudo de mercado',
    schema: deckFunnelSchema,
    example: { title: 'El mercado', levels: [{ value: '10.000', label: 'Total' }, { value: '800', label: 'Accesible' }] },
    load: () => import('./deck-funnel/Component.astro'),
  },
  'deck-matrix': {
    label: 'Deck: tabla de competencia',
    schema: deckMatrixSchema,
    example: { title: 'Competencia', columns: ['Nosotros', 'Otro'], rows: [{ label: 'Reservas online', cells: ['yes', 'partial'] }] },
    load: () => import('./deck-matrix/Component.astro'),
  },
  'deck-calc': {
    label: 'Deck: calculadora (comisión o participación)',
    schema: deckCalcSchema,
    example: { title: 'Haz la cuenta', kind: 'stake', postMoney: 1000000 },
    load: () => import('./deck-calc/Component.astro'),
  },
  'deck-flow': {
    label: 'Deck: la receta (canales que llegan al centro, con su recorrido y su reparto)',
    schema: deckFlowSchema,
    example: { title: 'Cómo *llegamos.*', hub: { label: 'Tu empresa' }, lanes: [{ label: 'Canal uno', steps: ['Primer paso', 'Segundo paso'] }, { label: 'Canal dos' }] },
    load: () => import('./deck-flow/Component.astro'),
  },
  'deck-model': {
    label: 'Deck: modelo por paquetes (el total se suma solo)',
    schema: deckModelSchema,
    example: { title: 'Cómo *ganamos dinero.*', packages: [{ name: 'Paquete uno', price: 25 }, { name: 'Paquete dos', price: 25 }] },
    load: () => import('./deck-model/Component.astro'),
  },
} as const satisfies Record<string, {
  label: string;
  schema: z.ZodTypeAny;
  /** Props mínimas válidas: punto de partida al crear un módulo desde la consola. */
  example: Record<string, unknown>;
  load: () => Promise<{ default: unknown }>;
  /** Modo presentación: si el módulo se parte en varias diapositivas, las props extra de cada una. */
  parts?: (props: Record<string, unknown>, ctx: ModuleContext) => Array<Record<string, unknown>>;
  /** Si devuelve true, el módulo no se enseña (p. ej. sin las cifras que tiene que poner el comercial). */
  hidden?: (props: Record<string, unknown>) => boolean;
}>;

export type BlockType = keyof typeof REGISTRY;

export function isBlockType(t: string): t is BlockType {
  return Object.prototype.hasOwnProperty.call(REGISTRY, t);
}
