/**
 * Fichas de promotora y de DJ (docs/CRM_DINAMICO.md §24, criterio de Cristian, 12-oct-2026). Comparten la empresa por
 * debajo (dueño, historial, personas, «Trabaja con»), pero no son locales: ni formato, ni aforo, ni Google Maps.
 *
 * Promotora: lo que importa es dónde trabaja (con días y frecuencia, en los enlaces) y si es de las que montan
 * dinámicas, juegos y contenido (esas quieren peticiones, pantalla y álbum). Las de techno o de «cartel de DJs y punto»
 * se suelen descartar. La fidelización no le aplica.
 * DJ: si es residente en algún sitio que nos interese, cuántos seguidores tiene (su caché: a un DJ grande no le
 * sirve «te doy lo que genere tu local»; a uno residente, sí), si quiere darse a conocer y su estilo.
 * Las respuestas van en la misma `qualification` (jsonb) que las del local, con sus propias claves.
 */
import type { Fit, Priority } from './priority';

export const STYLES = ['international', 'erasmus', 'commercial', 'latin', 'pop', 'lgtb', 'tardeo', 'house', 'techno', 'lineup'] as const;
export type Style = (typeof STYLES)[number];
/** Estilos con los que no solemos encajar (se suelen descartar): no puntúan y avisan. */
export const OFF_STYLES: readonly Style[] = ['techno', 'lineup'];

export const PROMOTER_OPTIONS = {
  pdyn: { yes: 1, partly: 0.5, no: 0 },              // ¿hace dinámicas, juegos, concursos?
  pcontent: { yes: 1, partly: 0.5, no: 0 },          // ¿cuida el contenido y las redes?
  // Eventos al mes; «few»: unas pocas al año (criterio de Cristian: «varias hacen a lo mejor 5 fiestas al año»).
  pevents: { few: 0.1, '1': 0.3, '2-3': 0.7, '4+': 1 },
  pagent: { yes: 1, maybe: 0.5, no: 0 },             // ¿la veo llevando Enjoy a las salas?
} as const;
export const PROMOTER_WEIGHTS = { pdyn: 35, pstyle: 20, pevents: 20, pcontent: 15, pagent: 10 } as const;

export const DJ_OPTIONS = {
  dres: { yes: 1, no: 0.2 },                                        // residente en algún sitio que nos interese
  dfollow: { '<1k': 0.5, '1-10k': 1, '10-50k': 0.6, '50k+': 0.15 }, // seguidores: el grande no es para nosotros
  dgrow: { yes: 1, no: 0.3 },                                       // quiere darse a conocer
} as const;
export const DJ_WEIGHTS = { dres: 40, dfollow: 25, dgrow: 20, dstyle: 15 } as const;
/** El caché que se le supone por sus seguidores. */
export const CACHE_OF: Record<keyof typeof DJ_OPTIONS.dfollow, 'small' | 'medium' | 'big'> = { '<1k': 'small', '1-10k': 'small', '10-50k': 'medium', '50k+': 'big' };

/**
 * Agencia de eventos o productora (criterio de Cristian, 3-dic-2026: Templeton, una agencia de Barcelona que pedía una
 * dinámica de ice-breaking para el plenario de una convención). Compra por evento para sus clientes y puede repetir.
 * Lo que importa: si sus clientes le piden interactividad, cuántos eventos hace, si nos metería en sus propuestas, el
 * aforo y si tiene la parte audiovisual resuelta (una fuente más en su realización). Qué eventos hace: varios a la vez,
 * informa pero no puntúa.
 */
export const AGENCY_TYPES = ['corporate', 'convention', 'incentive', 'launch', 'wedding', 'festival', 'private'] as const;
export const AGENCY_OPTIONS = {
  adyn: { yes: 1, partly: 0.5, no: 0 },                          // ¿sus clientes le piden interactividad o dinámicas?
  aevents: { few: 0.15, '5-20': 0.5, '20-50': 0.8, '50+': 1 },   // eventos al año
  aresell: { yes: 1, maybe: 0.5, no: 0 },                        // ¿nos metería en sus propuestas?
  asize: { '<100': 0.3, '100-500': 0.8, '500-2000': 1, '2000+': 1 }, // aforo habitual
  aav: { own: 1, provider: 0.8, none: 0.5 },                     // audiovisual: propio, proveedor o ninguno
} as const;
export const AGENCY_WEIGHTS = { adyn: 30, aevents: 25, aresell: 20, asize: 15, aav: 10 } as const;

/** Valores válidos de cada clave (para validar lo que llega de la ficha o de la IA). */
export const PROFILE_VALUES: Record<string, readonly string[]> = {
  pstyle: STYLES, dstyle: STYLES, atype: AGENCY_TYPES,
  ...Object.fromEntries(Object.entries({ ...PROMOTER_OPTIONS, ...DJ_OPTIONS, ...AGENCY_OPTIONS }).map(([k, v]) => [k, Object.keys(v)])),
};
export const PROFILE_MULTI = ['pstyle', 'dstyle', 'atype'];

/**
 * Estilos propios («añadir más», criterio de Cristian): lo que se escribe a mano (p. ej. «Flamenco»), de 2 a 30
 * letras, sin signos raros. Cuentan como estilo que encaja (no son de los que se descartan). Hasta MAX_CUSTOM_STYLES.
 */
export const MAX_CUSTOM_STYLES = 6;
export const cleanStyle = (raw: string): string => {
  const t = String(raw ?? '').normalize('NFC').replace(/[^\p{L}\p{N} &'/+.-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 30).trim();
  const k = t.toLowerCase();
  return (STYLES as readonly string[]).includes(k) ? k : t;
};
export const isCustomStyle = (v: string): boolean => v.length >= 2 && v.length <= 30 && cleanStyle(v) === v && !(STYLES as readonly string[]).includes(v);
export const isStyleValue = (v: string): boolean => (STYLES as readonly string[]).includes(v) || isCustomStyle(v);

type Q = Record<string, unknown>;
const list = (q: Q, k: string): string[] => (Array.isArray(q[k]) ? (q[k] as string[]) : q[k] ? [String(q[k])] : []).filter(isStyleValue);
const isOff = (x: string) => (OFF_STYLES as readonly string[]).includes(x);
/** Estilo: encaja si tiene alguno de los nuestros (o uno propio); 0 si solo tiene de los que se descartan. */
const styleFraction = (s: string[]): number | null => (!s.length ? null : s.some((x) => !isOff(x)) ? 1 : 0);
export const offStyle = (q: Q, key: 'pstyle' | 'dstyle') => { const s = list(q, key); return s.length > 0 && s.every(isOff); };
/** Los estilos propios de una empresa (los que no son de la lista). */
export const customStyles = (q: Q, key: 'pstyle' | 'dstyle'): string[] => list(q, key).filter(isCustomStyle);

function score(parts: Array<{ key: string; weight: number; f: number | null }>): Pick<Priority, 'score' | 'max' | 'parts' | 'unknown' | 'qualified'> {
  const ps = parts.map((p) => ({ key: p.key, weight: p.weight, points: p.f === null ? null : Math.round(p.f * p.weight * 10) / 10 }));
  const known = ps.reduce((s, p) => s + (p.points ?? 0), 0);
  const max = known + ps.filter((p) => p.points === null).reduce((s, p) => s + p.weight, 0);
  const unknown = ps.filter((p) => p.points === null).map((p) => p.key);
  return { score: Math.round(known), max: Math.round(max), parts: ps as Priority['parts'], unknown: unknown as Priority['unknown'], qualified: !unknown.length };
}
const pick = <T extends Record<string, number>>(o: T, v: unknown): number | null => (typeof v === 'string' && v in o ? o[v as keyof T] : null);
const kills = (q: Q): Priority['kills'] => (['coverage', 'validate', 'debt'] as const).filter((k) => q[k]);

/** Qué le encaja a una promotora: peticiones (fiesta con público que pide), pantalla y dinámicas, álbum (contenido). */
export function promoterFit(q: Q): Record<'requests' | 'screen' | 'photos', Fit> {
  const s = list(q, 'pstyle');
  const requests: Fit = !s.length ? null : s.some((x) => !isOff(x)) ? 'yes' : 'no';
  const screen: Fit = q.pdyn === 'yes' ? 'yes' : q.pdyn === 'partly' ? 'maybe' : q.pdyn === 'no' ? 'no' : null;
  const photos: Fit = q.pcontent === 'yes' ? 'yes' : q.pcontent === 'partly' ? 'maybe' : q.pcontent === 'no' ? 'no' : null;
  return { requests, screen, photos };
}

export function promoterPriority(q: Q): Priority {
  const k = kills(q);
  const r = score([
    { key: 'pdyn', weight: PROMOTER_WEIGHTS.pdyn, f: pick(PROMOTER_OPTIONS.pdyn, q.pdyn) },
    { key: 'pstyle', weight: PROMOTER_WEIGHTS.pstyle, f: styleFraction(list(q, 'pstyle')) },
    { key: 'pevents', weight: PROMOTER_WEIGHTS.pevents, f: pick(PROMOTER_OPTIONS.pevents, q.pevents) },
    { key: 'pcontent', weight: PROMOTER_WEIGHTS.pcontent, f: pick(PROMOTER_OPTIONS.pcontent, q.pcontent) },
    { key: 'pagent', weight: PROMOTER_WEIGHTS.pagent, f: pick(PROMOTER_OPTIONS.pagent, q.pagent) },
  ]);
  const f = promoterFit(q);
  return { ...r, out: k.length > 0, kills: k, score: k.length ? 0 : r.score, max: k.length ? 0 : r.max, kind: 'promoter',
    fit: { screen: f.screen, requests: f.requests, photos: f.photos, loyalty: null } };
}

export function djPriority(q: Q): Priority {
  const k = kills(q);
  const r = score([
    { key: 'dres', weight: DJ_WEIGHTS.dres, f: pick(DJ_OPTIONS.dres, q.dres) },
    { key: 'dfollow', weight: DJ_WEIGHTS.dfollow, f: pick(DJ_OPTIONS.dfollow, q.dfollow) },
    { key: 'dgrow', weight: DJ_WEIGHTS.dgrow, f: pick(DJ_OPTIONS.dgrow, q.dgrow) },
    { key: 'dstyle', weight: DJ_WEIGHTS.dstyle, f: styleFraction(list(q, 'dstyle')) },
  ]);
  const s = list(q, 'dstyle');
  const requests: Fit = q.dres === 'yes' ? 'yes' : !s.length ? null : s.some((x) => !isOff(x)) ? 'maybe' : 'no';
  return { ...r, out: k.length > 0, kills: k, score: k.length ? 0 : r.score, max: k.length ? 0 : r.max, kind: null,
    fit: { screen: null, requests, photos: null, loyalty: null } };
}


/** Qué le encaja a una agencia: la pantalla y las dinámicas (lo que piden sus clientes), las fotos y el álbum (el
 *  contenido para su cliente) y las canciones (si hay música en el evento). */
export function agencyPriority(q: Q): Priority {
  const k = kills(q);
  const r = score([
    { key: 'adyn', weight: AGENCY_WEIGHTS.adyn, f: pick(AGENCY_OPTIONS.adyn, q.adyn) },
    { key: 'aevents', weight: AGENCY_WEIGHTS.aevents, f: pick(AGENCY_OPTIONS.aevents, q.aevents) },
    { key: 'aresell', weight: AGENCY_WEIGHTS.aresell, f: pick(AGENCY_OPTIONS.aresell, q.aresell) },
    { key: 'asize', weight: AGENCY_WEIGHTS.asize, f: pick(AGENCY_OPTIONS.asize, q.asize) },
    { key: 'aav', weight: AGENCY_WEIGHTS.aav, f: pick(AGENCY_OPTIONS.aav, q.aav) },
  ]);
  const screen: Fit = q.adyn === 'yes' ? 'yes' : q.adyn === 'partly' ? 'maybe' : q.adyn === 'no' ? 'no' : null;
  const photos: Fit = q.adyn === 'yes' || q.aresell === 'yes' ? 'yes' : q.adyn == null && q.aresell == null ? null : 'maybe';
  return { ...r, out: k.length > 0, kills: k, score: k.length ? 0 : r.score, max: k.length ? 0 : r.max, kind: null,
    fit: { screen, requests: null, photos, loyalty: null } };
}
