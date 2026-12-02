import { describe, expect, it } from 'vitest';
import { forgetShared, forgetting, shortShared, SHORT_SHARED_MS } from './shared';

describe('lecturas compartidas (ráfagas de su IA, SciScreen 1-dic-2026)', () => {
  it('20 búsquedas a la vez leen una vez; pasado el rato, o tras escribir, se lee de nuevo', async () => {
    forgetShared();
    let reads = 0;
    const load = async () => { reads++; return ['Club Sol']; };
    const now = Date.now();
    await Promise.all(Array.from({ length: 20 }, () => shortShared('idx:t1:u1', load, now)));
    expect(reads).toBe(1);
    await shortShared('idx:t1:u1', load, now + SHORT_SHARED_MS + 1);
    expect(reads).toBe(2);
    const db = forgetting({ async updateAccount() { return true; }, async listZones() { return []; } });
    forgetShared();
    await shortShared('idx:t1:u1', load);
    expect(reads).toBe(3);
    await db.listZones();
    await shortShared('idx:t1:u1', load);
    expect(reads).toBe(3);
    await db.updateAccount();
    await shortShared('idx:t1:u1', load);
    expect(reads).toBe(4);
  });
  it('si la lectura falla, no se queda guardado el fallo', async () => {
    forgetShared();
    let n = 0;
    await expect(shortShared('k', async () => { n++; throw new Error('timeout'); })).rejects.toThrow('timeout');
    expect(await shortShared('k', async () => { n++; return 'ok'; })).toBe('ok');
    expect(n).toBe(2);
  });
});
