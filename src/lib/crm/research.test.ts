import { beforeEach, describe, expect, test } from 'vitest';
import { resetDemoDb, demoDb } from '../data/store';
import { demoAdminDb } from '../admin/db-demo';
import { demoAccountsDb } from '../accounts/db-demo';
import { demoCrmDb } from './db-demo';
import { createCrmService } from './service';
import { AdminError } from '../admin/service';
import { claudeResearch, fixtureResearch, researchSystem, researchTool, sanitizeResearch, SAVE_TOOL, sourceUrl, SYSTEM, SYSTEM_GENERAL, userPrompt, type ResearchApi } from './research';

const ENJOY = '00000000-0000-4000-8000-000000000e01';
const REP = '11111111-1111-4111-8111-111111111111';
const svc = (api: ResearchApi | null) => createCrmService(demoCrmDb(REP), demoAccountsDb(REP), demoAdminDb(), { userId: REP, email: 'rep@enjoy.test', displayName: null, tenantId: ENJOY, role: 'rep' } as never, { places: null, routes: null, research: api });
const ctx = { known: {}, contact: {}, people: [] as string[], now: new Date('2026-10-09T10:00:00Z') };
const SRC = 'https://salax.test/agenda';

describe('qué se acepta de la IA', () => {
  test('solo con fuente (URL) y prueba; valores dentro de lo permitido', () => {
    const r = sanitizeResearch({
      summary: 'Sala de conciertos.', look: ['Mira sus stories'],
      qualification: [
        { key: 'nights', value: '4+', evidence: 'Abre de jueves a domingo', source: SRC },
        { key: 'nights', value: '2', evidence: 'repetida', source: SRC },
        { key: 'screens', value: 'muchas', evidence: 'fuera de lo permitido', source: SRC },
        { key: 'decider', value: 'onsite', evidence: 'la IA no puede saberlo', source: SRC },
        { key: 'validate', value: 'true', evidence: 'solo si lo dicen ellos', source: SRC },
        { key: 'scale', value: 'single', evidence: 'Un solo local', source: 'sin-url' },
        { key: 'dynamics', value: 'yes', evidence: '', source: SRC },
      ],
      contact: [
        { key: 'email', value: 'Hola@SalaX.test', evidence: 'Pie de la web', source: SRC },
        { key: 'phone', value: 'llámanos', evidence: 'no es un teléfono', source: SRC },
        { key: 'instagram', value: '@sala_x', evidence: 'Enlace en la web', source: SRC },
      ],
      people: [{ name: 'Ana Ruiz', role: 'Programadora', instagram: null, linkedin: 'https://www.linkedin.com/in/ana', evidence: 'Entrevista', source: SRC }],
      sources: [{ title: 'Agenda', url: SRC }, { title: 'rota', url: 'javascript:alert(1)' }],
    }, ctx);
    expect(r.suggestions.map((s) => (s.kind === 'person' || s.kind === 'group' ? s.name : `${s.key}=${s.value}`)))
      .toEqual(['nights=4+', 'email=hola@salax.test', 'instagram=https://www.instagram.com/sala_x/', 'Ana Ruiz']);
    expect(r.suggestions.every((s) => s.status === 'open' && s.source === SRC)).toBe(true);
    expect(r.sources).toEqual([{ title: 'Agenda', url: SRC }]);
    expect(r.summary).toBe('Sala de conciertos.');
    expect(r.at).toBe('2026-10-09T10:00:00.000Z');
  });

  test('no propone lo que ya está en la ficha', () => {
    const r = sanitizeResearch({
      qualification: [{ key: 'nights', value: '3', evidence: 'x', source: SRC }],
      contact: [{ key: 'email', value: 'a@b.test', evidence: 'x', source: SRC }],
      people: [{ name: 'marta ruiz', role: null, instagram: null, linkedin: null, evidence: 'x', source: SRC }],
    }, { ...ctx, known: { nights: '4+' }, contact: { email: 'ya@hay.test' }, people: ['Marta Ruiz'] });
    expect(r.suggestions).toEqual([]);
  });

  test('basura → vacío, sin romper', () => {
    expect(sanitizeResearch(null, ctx)).toMatchObject({ summary: '', look: [], suggestions: [], sources: [] });
    expect(sanitizeResearch({ qualification: 'x', people: [null] }, ctx).suggestions).toEqual([]);
  });

  test('fuentes: solo http(s) con dominio', () => {
    expect(sourceUrl('https://a.test/x')).toBe('https://a.test/x');
    expect(sourceUrl('ftp://a.test')).toBeNull();
    expect(sourceUrl('http://localhost')).toBeNull();
    expect(sourceUrl(3)).toBeNull();
  });

  test('la herramienta es estricta y el prompt lleva lo que sabemos', () => {
    expect(SAVE_TOOL.strict).toBe(true);
    expect(SAVE_TOOL.input_schema.additionalProperties).toBe(false);
    const p = userPrompt({ name: 'Sala X', city: 'Valencia', address: null, website: null, instagram: null, seller: 'Enjoy', known: { nights: '4+' },
      sector: { name: 'Ocio nocturno', icp: 'Salas con DJ', personas: ['Dueño'] } });
    expect(p).toContain('Sala X'); expect(p).toContain('Valencia'); expect(p).toContain('Salas con DJ'); expect(p).toContain('"nights":"4+"');
  });
  test('grupo: con fuente y prueba se propone; sin fuente, la propia empresa o el grupo en el que ya está, no', () => {
    const ctx = { known: {}, contact: {}, people: [], now: new Date('2026-11-01T10:00:00Z'), qual: false, name: 'Essential Diet' };
    const g = (group: Record<string, string>, extra: Record<string, unknown> = {}) => sanitizeResearch({ summary: 'x', group }, { ...ctx, ...extra }).suggestions.filter((x) => x.kind === 'group');
    const ok = { name: 'Ligna Diet Pharma', relation: 'marca de', evidence: 'Essential Diet es una marca de Ligna Diet Pharma, S.L.', source: 'https://essentialdiet.es/aviso-legal' };
    expect(g(ok)).toEqual([expect.objectContaining({ kind: 'group', name: 'Ligna Diet Pharma', relation: 'marca de', status: 'open' })]);
    expect(g({ ...ok, source: 'no-es-una-url' })).toEqual([]);
    expect(g({ ...ok, evidence: '' })).toEqual([]);
    expect(g({ name: '', relation: '', evidence: '', source: '' })).toEqual([]);
    expect(g({ ...ok, name: 'essential diet' })).toEqual([]);
    expect(g(ok, { group: 'Ligna Diet Pharma' })).toEqual([]);
  });
  test('el prompt lleva la razón social y el CIF, para buscar el grupo', () => {
    const p = userPrompt({ name: 'Essential Diet', city: null, address: null, website: null, instagram: null, seller: 'SciScreen', known: {}, sector: null, legalName: 'Ligna Diet Pharma, S.L.', taxId: 'B12345678' });
    expect(p).toContain('Razón social (de su aviso legal): Ligna Diet Pharma, S.L.'); expect(p).toContain('CIF: B12345678');
    expect(SYSTEM_GENERAL).toMatch(/Grupo: comprueba/); expect(SYSTEM).toMatch(/Grupo: comprueba/);
  });
  test('sin sector, la IA sabe a quién vende el espacio (empresas importadas sin sector)', () => {
    const base = { name: 'Essential Diet', city: null, address: null, website: 'https://essentialdiet.es', instagram: null, seller: 'SciScreen. Revisión científica de claims.', known: {},
      clients: ['Laboratorios de suplementos (marcas con claims de salud)', 'Cadenas de gimnasios'] };
    const p = userPrompt({ ...base, sector: null });
    expect(p).toContain('A quién vende el equipo'); expect(p).toContain('Laboratorios de suplementos'); expect(p).toContain('Cadenas de gimnasios');
    // Con sector, manda el suyo.
    expect(userPrompt({ ...base, sector: { name: 'Laboratorios', icp: 'Marcas con claims', personas: [] } })).not.toContain('A quién vende el equipo');
  });
});

describe('investigar desde la ficha', () => {
  beforeEach(() => { resetDemoDb(); });
  const marina = () => demoDb().account.find((a) => a.name === 'Sala Marina')!;

  test('sin clave: 503 con el motivo', async () => {
    await expect(svc(null).aiRun(marina().id, { sector: null, seller: 'Enjoy' })).rejects.toMatchObject({ status: 503 });
  });

  test('propone, aceptar lo guarda en la ficha (sin pisar) y descartar no', async () => {
    const s = svc(fixtureResearch());
    const id = marina().id;
    const r = await s.aiRun(id, { sector: null, seller: 'Enjoy' });
    // decider (no se puede saber desde fuera), scale (sin prueba) y la web sin fuente se descartan solos.
    expect(r.suggestions.map((x) => (x.kind === 'person' || x.kind === 'group' ? x.kind : x.key))).toEqual(['nights', 'screens', 'email', 'person']);
    expect(marina().owner_id ?? null).toBeNull();  // investigar no reserva
    const by = (k: string) => r.suggestions.find((x) => (x.kind === 'person' || x.kind === 'group' ? x.kind : x.key) === k)!.id;
    await s.aiDecide(id, by('nights'), true);
    await s.aiDecide(id, by('email'), true);
    await s.aiDecide(id, by('person'), true);
    await s.aiDecide(id, by('screens'), false);
    const a = marina();
    expect(a.qualification).toMatchObject({ nights: '3' });
    expect((a.qualification as Record<string, unknown>).screens).toBeUndefined();
    expect(a.email).toBe('hola@ejemplo.test');
    const people = await s.company(id);
    expect(JSON.stringify(people)).toContain('Laura Gil');
    const saved = await s.aiResearch(id);
    expect(saved?.suggestions.map((x) => x.status)).toEqual(['accepted', 'dismissed', 'accepted', 'accepted']);
    await expect(s.aiDecide(id, by('nights'), true)).rejects.toBeInstanceOf(AdminError);  // ya decidida
  });

  test('no se investiga dos veces seguidas', async () => {
    const s = svc(fixtureResearch());
    await s.aiRun(marina().id, { sector: null, seller: 'Enjoy' });
    await expect(s.aiRun(marina().id, { sector: null, seller: 'Enjoy' })).rejects.toMatchObject({ status: 409 });
  });

  test('tope de investigaciones al día: 5 por persona y 15 por espacio (y no cuenta la que no cabe)', async () => {
    const s = svc(fixtureResearch());
    const day = new Date().toISOString().slice(0, 10);
    demoDb().usage_counter.push({ tenant_id: ENJOY, user_id: REP, kind: 'research', day, n: 4 });
    await s.aiRun(marina().id, { sector: null, seller: 'Enjoy' });
    const other = demoDb().account.find((a) => a.tenant_id === ENJOY && (!a.owner_id || a.owner_id === REP) && a.id !== marina().id)!;
    await expect(s.aiRun(other.id, { sector: null, seller: 'Enjoy' })).rejects.toMatchObject({ status: 409, message: expect.stringContaining('máximo al día por persona') });
    expect(demoDb().usage_counter.find((x) => x.user_id === REP && x.kind === 'research')?.n).toBe(5);
    // El espacio entero: aunque esta persona no haya hecho ninguna.
    demoDb().usage_counter = demoDb().usage_counter.filter((x) => x.kind !== 'research');
    demoDb().usage_counter.push({ tenant_id: ENJOY, user_id: 'otra', kind: 'research', day, n: 15 });
    await expect(s.aiRun(other.id, { sector: null, seller: 'Enjoy' })).rejects.toMatchObject({ status: 409, message: expect.stringContaining('en este espacio') });
  });

  test('si la IA falla: 503 y no se guarda nada', async () => {
    const s = svc({ async research() { throw new Error('timeout'); } });
    await expect(s.aiRun(marina().id, { sector: null, seller: 'Enjoy' })).rejects.toMatchObject({ status: 503 });
    expect(await s.aiResearch(marina().id)).toBeNull();
  });
});

describe('la llamada a Claude', () => {
  const msg = (content: unknown[], stop: string) => ({ id: 'm', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content, stop_reason: stop, stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 } });
  test('modelo, herramientas web, respaldo y pausa; devuelve lo de save_research', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const headers: string[] = [];
    const replies = [
      msg([{ type: 'text', text: 'Buscando…' }], 'pause_turn'),
      msg([{ type: 'tool_use', id: 't1', name: 'save_research', input: { summary: 'ok', look: [], qualification: [], contact: [], people: [], sources: [] } }], 'tool_use'),
    ];
    const fake = (async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      headers.push(new Headers(init.headers).get('anthropic-beta') ?? '');
      return new Response(JSON.stringify(replies.shift()), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    const out = await claudeResearch('k', fake).research({ name: 'Sala X', city: 'Valencia', address: null, website: null, instagram: null, sector: null, seller: 'Enjoy', known: {} });
    expect(out).toMatchObject({ summary: 'ok' });
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toMatchObject({ model: 'claude-sonnet-5-5', fallbacks: 'default', output_config: { effort: 'medium' } });
    expect((bodies[0].tools as Array<{ name: string }>).map((t) => t.name)).toEqual(['web_search', 'web_fetch', 'save_research']);
    expect(headers[0]).toContain('server-side-fallback-2026-07-01');
    // Tras la pausa, el turno del asistente vuelve tal cual.
    expect((bodies[1].messages as Array<{ role: string }>).map((m) => m.role)).toEqual(['user', 'assistant']);
  });
  test('si se niega: null', async () => {
    const fake = (async () => new Response(JSON.stringify(msg([], 'refusal')), { status: 200, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
    expect(await claudeResearch('k', fake).research({ name: 'X', city: null, address: null, website: null, instagram: null, sector: null, seller: 'E', known: {} })).toBeNull();
  });
});

describe('investigar sin cualificación en el espacio (§45)', () => {
  beforeEach(() => { resetDemoDb(); });
  test('herramienta y sistema: con ella los de siempre; sin ella, sin criterios ni copy de la noche', () => {
    expect(researchTool()).toBe(SAVE_TOOL);
    expect(researchTool('nightlife')).toBe(SAVE_TOOL);
    expect(researchSystem('nightlife')).toBe(SYSTEM);
    const tool = researchTool(null);
    expect(tool.strict).toBe(true);
    expect(tool.input_schema.required).not.toContain('qualification');
    expect(tool.input_schema.properties).not.toHaveProperty('qualification');
    const text = JSON.stringify(tool) + researchSystem(null);
    for (const w of [/\bDJ\b/i, /promotora/i, /pantalla/i, /discoteca/i, /local/i, /noche/i, /eventos/i]) expect(text).not.toMatch(w);
  });
  test('lo que llegue de cualificación no se propone', () => {
    const r = sanitizeResearch({ qualification: [{ key: 'nights', value: '3', evidence: 'x', source: 'https://a.example/b' }] }, { known: {}, contact: {}, people: [], now: new Date(), qual: false });
    expect(r.suggestions).toEqual([]);
  });
  test('en un espacio sin ella: contacto, personas y grupo (sin cualificación)', async () => {
    demoDb().crm_settings.forEach((x) => { x.qualification = null; });
    const s = svc(fixtureResearch());
    const id = demoDb().account.find((a) => a.name === 'Sala Marina')!.id;
    const r = await s.aiRun(id, { sector: null, seller: 'Oquea' });
    expect(r.suggestions.map((x) => x.kind)).toEqual(['contact', 'person', 'group']);
    expect(r.summary).not.toMatch(/noche|local/i);
  });
  test('la petición a Claude, sin cualificación', async () => {
    let body: Record<string, unknown> = {};
    const fake = (async (_u: string, init: RequestInit) => { body = JSON.parse(String(init.body)); return new Response('{"type":"error","error":{"type":"invalid_request_error","message":"x"}}', { status: 400 }); }) as unknown as typeof fetch;
    await expect(claudeResearch('k', fake).research({ name: 'Azul', city: null, address: null, website: null, instagram: null, sector: null, seller: 'Oquea', known: {}, pack: null })).rejects.toBeTruthy();
    expect(body.system).toBe(SYSTEM_GENERAL);
    expect(JSON.stringify(body.tools)).not.toContain('"qualification"');
  });
});

describe('idioma de quien investiga', () => {
  test('el resumen, en el idioma del comercial (coreano); en español, el sistema de siempre', () => {
    expect(researchSystem(null, 'ko')).toContain('Escribe en coreano');
    expect(researchSystem(null, 'ko')).not.toContain('Escribe en español');
    expect(researchSystem(null, 'es')).toBe(SYSTEM_GENERAL);
    expect(researchSystem(undefined, null)).toBe(SYSTEM);
  });
});

describe('qué mirar (docs/CRM_DINAMICO.md §13)', () => {
  beforeEach(() => { resetDemoDb(); });
  const ADMIN = '22222222-2222-4222-8222-222222222222';
  const OLD_WEB = { url: 'http://salamarina.es/', ok: true, https: false, mobile: false, year: 2016, platform: 'WordPress 4.9.8', old: ['jQuery 1.12.4'],
    legal: { notice: true, privacy: false, cookies: false, terms: false }, cookieBanner: false, trackers: ['Google Analytics'] };
  const web = { async scan() { return { instagram: null, facebook: null, linkedin: null, email: null }; }, async audit() { return OLD_WEB; } };
  const as = (user: string, role: string, api: ResearchApi | null) => createCrmService(demoCrmDb(user), demoAccountsDb(user), demoAdminDb(), { userId: user, email: 'x@enjoy.test', displayName: null, tenantId: ENJOY, role } as never, { places: null, routes: null, research: api, website: web });
  const marina = () => demoDb().account.find((a) => a.name === 'Sala Marina')!;

  test('cada punto contestado, solo si se pidió; veredictos y fuentes limpios', () => {
    const raw = { summary: 'x', look: [], checks: [{ point: 'Cookies', verdict: 'problem', detail: 'No tiene banner.', source: '' }, { point: 'Web antigua', verdict: 'rara', detail: 'd', source: 'https://salamarina.es/' }, { point: '', verdict: 'ok', detail: '', source: '' }] };
    expect(sanitizeResearch(raw, ctx).checks).toBeUndefined();
    const r = sanitizeResearch(raw, { ...ctx, focus: '¿Cookies?\n¿Web antigua?', web: OLD_WEB });
    expect(r.checks).toEqual([
      { point: 'Cookies', verdict: 'problem', detail: 'No tiene banner.', source: null },
      { point: 'Web antigua', verdict: 'unknown', detail: 'd', source: 'https://salamarina.es/' },
    ]);
    expect(r.web).toEqual(OLD_WEB);
  });
  test('la petición lleva lo que quiere saber el equipo y lo comprobado en su web', () => {
    const p = userPrompt({ name: 'Sala Marina', city: null, address: null, website: 'salamarina.es', instagram: null, sector: null, seller: 'Webs', known: {}, focus: '¿Su web parece antigua?', webAudit: OLD_WEB });
    expect(p).toContain('Lo que el equipo quiere saber');
    expect(p).toContain('¿Su web parece antigua?');
    expect(p).toContain('privacidad: no');
    expect(userPrompt({ name: 'X', city: null, address: null, website: null, instagram: null, sector: null, seller: 'Webs', known: {}, webAudit: null })).toContain('No tiene web conocida');
    expect(SAVE_TOOL.input_schema.required).toContain('checks');
  });
  test('lo de siempre lo cambia el admin; investigar lo usa, o lo de esta vez', async () => {
    await expect(as(REP, 'rep', null).saveResearchFocus({ focus: 'x', web: true })).rejects.toMatchObject({ status: 403 });
    await as(ADMIN, 'admin', null).saveResearchFocus({ focus: '¿Su web parece antigua?\n¿Tiene política de cookies?', web: 'on' });
    expect(await as(REP, 'rep', null).researchFocus()).toEqual({ focus: '¿Su web parece antigua?\n¿Tiene política de cookies?', web: true });
    marina().website = 'https://salamarina.es';
    let seen: Record<string, unknown> = {};
    const api: ResearchApi = { async research(i) { seen = i as never; return fixtureResearch().research(i); } };
    const r = await as(REP, 'rep', api).aiRun(marina().id, { sector: null, seller: 'Webs' });
    expect(seen.focus).toContain('antigua');
    expect(seen.webAudit).toEqual(OLD_WEB);
    expect(r.web).toEqual(OLD_WEB);
    expect(r.checks?.map((c) => [c.point.slice(0, 12), c.verdict])).toEqual([['¿Su web pare', 'problem'], ['¿Tiene polít', 'problem']]);
    // Esta vez, otra cosa y sin revisar la web.
    demoDb().account.find((a) => a.id === marina().id)!.ai_research_at = null;
    const r2 = await as(REP, 'rep', api).aiRun(marina().id, { sector: null, seller: 'Webs' }, { focus: '¿Qué dicen sus reseñas?', web: false });
    expect(seen.webAudit).toBeUndefined();
    expect(r2.web).toBeUndefined();
    expect(r2.checks).toEqual([{ point: '¿Qué dicen sus reseñas?', verdict: 'unknown', detail: 'Ejemplo de prueba: no se ha comprobado.', source: null }]);
  });
});

describe('qué sabe la IA al investigar (Templeton, 3-dic-2026)', () => {
  test('su tipo, lo apuntado y la pista del comercial van en la petición', () => {
    const p = userPrompt({ name: 'Templeton', city: null, address: null, website: null, instagram: null, sector: null, seller: 'Enjoy', known: {},
      kind: 'Agencia de eventos', context: '- Email de Teresa pidiendo un ice-breaking para una convención\n- Dominios de sus emails: templeton.es', hint: 'agencia de Barcelona' });
    expect(p).toContain('Qué es (su tipo en el CRM): Agencia de eventos');
    expect(p).toContain('agencia de Barcelona');
    expect(p).toContain('templeton.es');
    expect(userPrompt({ name: 'Gecko', city: null, address: null, website: null, instagram: null, sector: null, seller: 'Enjoy', known: {} })).not.toContain('su tipo en el CRM');
  });
});
