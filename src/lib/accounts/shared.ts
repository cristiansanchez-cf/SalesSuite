/**
 * Lecturas compartidas unos segundos (en la misma instancia): las ráfagas de búsquedas en paralelo de una IA (SciScreen,
 * 1-dic-2026: 20-60 a la vez, y cada una cargaba todas las empresas) leen una vez. Corto a propósito y, en cuanto algo
 * escribe empresas, personas o zonas, se olvida todo (forgetting): nunca se ve un nombre viejo tras cambiarlo.
 */
export const SHORT_SHARED_MS = 4000;
const shared = new Map<string, { at: number; p: Promise<unknown> }>();

export function shortShared<T>(key: string, load: () => Promise<T>, now = Date.now()): Promise<T> {
  const hit = shared.get(key);
  if (hit && now - hit.at < SHORT_SHARED_MS) return hit.p as Promise<T>;
  if (shared.size > 500) for (const [k, v] of shared) if (now - v.at >= SHORT_SHARED_MS) shared.delete(k);
  const p = load();
  shared.set(key, { at: now, p });
  p.catch(() => { if (shared.get(key)?.p === p) shared.delete(key); });
  return p;
}
export function forgetShared() { shared.clear(); }

const WRITES = /^(insert|update|delete|remove|merge|classify|move|save|set|upsert|create|touch|qualify|import|undo|restore|discard|link|unlink|bump)/;
/** El acceso a datos tal cual, pero lo que escribe olvida lo compartido (antes y después de escribir). */
export function forgetting<T extends object>(db: T): T {
  return new Proxy(db, {
    get(target, prop, recv) {
      const v = Reflect.get(target, prop, recv);
      if (typeof v !== 'function' || typeof prop !== 'string' || !WRITES.test(prop)) return v;
      return async (...a: unknown[]) => { forgetShared(); try { return await (v as (...x: unknown[]) => unknown).apply(target, a); } finally { forgetShared(); } };
    },
  });
}
