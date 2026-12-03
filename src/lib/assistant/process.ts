/**
 * Un mensaje de alguien del equipo al número del espacio (docs/ASSISTANT.md): se le reconoce por su teléfono, se actúa
 * con sus permisos (como en Correos al CRM) y se le contesta por el mismo WhatsApp. Lo de los demás números sigue el
 * camino de los leads (inbound.ts).
 */
import type { EditReader } from './edits';
import type { AdminContext } from '../admin/auth';
import { AdminError } from '../admin/service';
import { cleanupContext, researchContext } from '../crm/research-context';
import { nameScore } from '../crm/notes';
import { env } from '../env';
import { claudeDrafter, fixtureDrafter, type Drafter } from './draft';
import type { Inbound, WhatsApp } from '../leads/whatsapp';
import { logQuietly, type LearningStore, type LogRow } from '../learning/store';
import type { AssistantDb, Member } from './db';
import { handle, type AssistantOps, type Incoming, type Reply } from './flow';
import type { Transcriber } from './transcribe';
import { shotText, type ScreenshotReader } from './screenshot';
import { placeIn, searchPlaces } from './places';
import { isPlaceKey, pathForKey } from '../accounts/spain';
import { assistantMessages } from './messages';
import { withUsageScope } from '../usage/meter';

export interface AssistantDeps {
  db: AssistantDb;
  wa: WhatsApp | null;
  transcribe: Transcriber | null;
  /** Lee capturas de conversaciones (Claude). */
  screenshot?: ScreenshotReader | null;
  /** Entiende los arreglos de fichas (edits.ts). */
  edits?: EditReader | null;
  actAs: (tenantId: string, userId: string) => Promise<AdminContext | null>;
  now: Date;
  /** Aprender de las conversaciones (docs/APRENDIZAJE.md): se guarda cada mensaje y lo que se contesta. */
  learning?: LearningStore | null;
}
export const digitsOf = (phone: string) => phone.replace(/\D/g, '');

/** ¿Es del equipo de este espacio? (el número que recibe dice el espacio). */
export async function teamMember(db: AssistantDb, tenantId: string, from: string): Promise<Member | null> {
  const d = digitsOf(from);
  if (d.length < 9) return null;
  return (await db.membersByPhone(d)).find((m) => m.tenantId === tenantId) ?? null;
}

export function drafterFromEnv(): Drafter | null {
  if (env('AI_RESEARCH_FIXTURE') === '1') return fixtureDrafter;
  const k = env('ANTHROPIC_API_KEY');
  return k ? claudeDrafter(k) : null;
}
/** Mañana a las 10:00 (como los próximos pasos de la regla). */
const tomorrow = (now: Date) => { const d = new Date(now.getTime() + 86_400_000); return `${d.toISOString().slice(0, 10)}T10:00:00`; };

export function opsFor(admin: AdminContext, o: { drafter?: Drafter | null; locale?: string; now?: Date; editor?: EditReader | null } = {}): AssistantOps {
  let ctx: Awaited<ReturnType<typeof cleanupContext>> | null = null;
  const context = async () => (ctx ??= await cleanupContext(admin).catch(() => ({ seller: '', clients: [], sectors: {} })));
  const drafter = o.drafter === undefined ? drafterFromEnv() : o.drafter;
  return {
    async split(text) { return admin.crm.notesSplit(text, await context()); },
    search: (q) => admin.crm.accountSearch(q),
    // La ciudad de las empresas nuevas (places.ts) → su zona, creándola si falta (como el buscador de ciudades del CRM).
    async apply(rows) {
      const out = [];
      // La hora del próximo paso, en su zona horaria (la de su resumen de la mañana).
      const tz = (await admin.notifications.dailyPref().catch(() => null))?.timezone ?? 'Europe/Madrid';
      const kinds = (rows as Array<Record<string, unknown>>).some((r) => r.entity) ? await admin.accounts.kinds().catch(() => []) : [];
      for (const r of rows as Array<Record<string, unknown>>) {
        const { place, entity, ...row } = r;
        // La empresa nueva, con el tipo de lo que es (el primero de esa ficha en el espacio); si no hay, el de siempre.
        const kind = entity ? kinds.find((k) => k.profile === entity)?.key : undefined;
        if (kind) row.kind = kind;
        let zoneId: string | null = null;
        if (typeof place === 'string' && place) {
          try {
            const path = isPlaceKey(place) ? pathForKey(place) : null;
            zoneId = path ? await admin.accounts.ensurePath(path) : await admin.crm.pickZone(place);
          } catch (e) { console.warn('[assistant] ciudad', e instanceof Error ? e.message : e); }
        }
        out.push({ ...row, tz, ...(zoneId ? { zoneId } : {}) });
      }
      return admin.crm.notesApply(out);
    },
    // Empresa nueva (criterio de Cristian, 3-dic-2026): su ficha de Google, si una de las que salen es ella (el nombre
    // coincide y solo una), y la investigación con IA (propone contacto y personas; nada se guarda sin aceptarlo).
    async research(accountId, hint) {
      const a = (await admin.accounts.get(accountId)).account;
      let place: string | null = null;
      let filled: string[] = [];
      if (admin.crm.hasGoogle() && !a.placeId) {
        try {
          const same = (await admin.crm.googleCandidates(accountId)).filter((c) => nameScore(a.name, c.name) >= 0.9);
          if (same.length === 1) {
            const r = await admin.crm.googleApply(accountId, same[0]!.placeId);
            place = same[0]!.address ?? same[0]!.name;
            filled = r.filled;
          }
        } catch (e) { console.warn('[assistant] google', e instanceof Error ? e.message : e); }
      }
      let summary: string | null = null;
      let open = 0;
      let error: string | null = null;
      if (admin.crm.hasAi()) {
        try {
          const r = await admin.crm.aiRun(accountId, await researchContext(admin, a.segmentId), hint ? { hint } : {});
          summary = r.summary?.trim() || null;
          open = r.suggestions.filter((x) => x.status === 'open').length;
        } catch (e) {
          console.warn('[assistant] investigar', e instanceof Error ? e.message : e);
          // Lo que se puede contar (espera, tope del día): el mensaje del CRM; lo demás, genérico.
          error = e instanceof AdminError && e.status < 500 ? e.message : null;
        }
      }
      if (!place && !summary && !open && !error && !admin.crm.hasGoogle() && !admin.crm.hasAi()) return null;
      return { name: a.name, place, filled, summary, open, error };
    },
    async edit(accountId, e) {
      // Arreglar una ficha: solo lo que pide (nombre, ciudad, tipo, descartar o recuperar, con quién trabaja, una nota).
      const a = (await admin.accounts.get(accountId)).account;
      if (e.name || e.place) {
        let zoneId = a.zoneId;
        if (e.place) {
          const path = isPlaceKey(e.place.v) ? pathForKey(e.place.v) : null;
          zoneId = path ? await admin.accounts.ensurePath(path) : await admin.crm.pickZone(e.place.v);
        }
        await admin.accounts.update(accountId, { name: e.name ?? a.name, zoneId, segmentId: a.segmentId, address: a.address, externalRef: a.externalRef, notes: a.notes });
      }
      if (e.kind) await admin.crm.classifyAccount(accountId, { kind: e.kind });
      if (e.discard) await admin.crm.classifyAccount(accountId, { reason: e.discard.reason, note: e.discard.note ?? null });
      else if (e.restore) await admin.crm.classifyAccount(accountId, { reason: null });
      if (e.linkTo) await admin.crm.workLinkAdd(accountId, e.linkTo.id ? { otherId: e.linkTo.id } : { name: e.linkTo.name });
      if (e.note) await admin.crm.logActivity(accountId, { channel: 'other', outcome: 'note', note: e.note });
      const b = (await admin.accounts.get(accountId)).account;
      return { name: b.name, zone: b.zonePath ?? '' };
    },
    // Sin lector de IA (sin clave): no hay «understand» y se usan las frases fijas («Corrige X: …»).
    ...(o.editor ? { async understand(text: string) {
      const kinds = (await admin.accounts.kinds().catch(() => [])).map((k) => ({ key: k.key, label: k.label }));
      return o.editor!(text, { kinds, today: (o.now ?? new Date()).toISOString().slice(0, 10) });
    } } : {}),
    // Cualificar por WhatsApp: lo que falta y marcar lo que cuenta (docs/ASSISTANT.md §Cualificar).
    async qualGaps(accountId) { return admin.crm.qualGaps(accountId); },
    ...(admin.crm.hasNotes() ? { async qualifyFrom(accountId: string, text: string) { return admin.crm.qualifyFrom(accountId, text); } } : {}),
    async kindLabel(key) { return (await admin.accounts.kinds().catch(() => [])).find((k) => k.key === key)?.label ?? key; },
    async placeIn(text) { return placeIn(text, (await admin.accounts.territory()).zones); },
    async places(q) {
      const zones = (await admin.accounts.territory()).zones;
      const own = searchPlaces(q, zones);
      if (own.length) return own;
      // Fuera del catálogo (otro país, un pueblo): Google, como el buscador de ciudades.
      const g = await admin.crm.citySearch(q).catch(() => []);
      return g.slice(0, 5).map((x) => ({ v: x.v, label: [x.n, x.p].filter(Boolean).join(' · ') }));
    },
    async draft(item) {
      if (!drafter) throw new Error('sin IA');
      const c = await context();
      const text = await drafter(item, { seller: c.seller, signer: admin.session.displayName || admin.session.email, locale: o.locale ?? 'es' });
      if (!text) throw new Error('sin propuesta');
      return text;
    },
    // «Hecho»: le ha escrito (por WhatsApp) y está esperando respuesta; la regla propone lo siguiente.
    async done(accountId) {
      const { account } = await admin.accounts.get(accountId);
      const next = await admin.crm.logActivity(accountId, { channel: 'whatsapp', outcome: 'no_reply', note: 'Mensaje de seguimiento (recordatorio del asistente de WhatsApp)' });
      return { name: account.name, nextAt: next?.at ? new Date(next.at).toISOString() : null };
    },
    async brief(accountId) {
      const [{ account }, tl] = await Promise.all([admin.accounts.get(accountId), admin.crm.timeline(accountId)]);
      return { name: account.name, discarded: !!account.discardedAt, next: tl.next ? { step: tl.next.step, at: tl.next.at } : null,
        last: tl.items.slice(0, 3).map((i) => ({ at: i.happenedAt, channel: i.channel, outcome: i.outcome, note: i.note })) };
    },
    async agenda() {
      const { agendaOf } = await import('./reminders');
      return agendaOf(await admin.crm.today({ week: true }));
    },
    async leadOk(leadId) {
      const { leadsFor } = await import('../leads/service');
      const r = await (await leadsFor(admin)).accept(leadId, { whatsapp: true });
      return { name: r.name, whatsapp: r.whatsapp ? { minutes: r.whatsapp.minutes, soon: r.whatsapp.soon } : null, why: r.why };
    },
    async leadNo(leadId) {
      const { leadsFor } = await import('../leads/service');
      const svc = await leadsFor(admin);
      const { lead } = await svc.detail(leadId);
      await svc.reject(leadId, 'Rechazado desde el aviso por WhatsApp');
      return { name: lead.name };
    },
    async later(accountId) {
      const { account } = await admin.accounts.get(accountId);
      await admin.crm.setNextStep(accountId, { step: account.nextStep ?? undefined, at: tomorrow(o.now ?? new Date()), contactId: account.nextContactId ?? null, channel: account.nextChannel ?? null });
      return { name: account.name };
    },
  };
}

/** WhatsApp corta el texto de un mensaje con botones a 1.024 caracteres y uno normal a 4.096. */
export const BUTTON_BODY_MAX = 1000;
const TEXT_MAX = 3800;
/** Un texto largo en trozos que caben en un mensaje, cortando por párrafos (y, si un párrafo no cabe, por líneas o frases). */
export function chunks(text: string, max = TEXT_MAX): string[] {
  const out: string[] = [];
  let cur = '';
  const push = (piece: string, sep: string) => {
    if (!cur) cur = piece;
    else if (cur.length + sep.length + piece.length <= max) cur += sep + piece;
    else { out.push(cur); cur = piece; }
  };
  for (const para of text.split(/\n{2,}/)) {
    if (para.length <= max) { push(para, '\n\n'); continue; }
    for (const ln of para.split('\n')) {
      if (ln.length <= max) { push(ln, '\n'); continue; }
      for (const bit of ln.match(new RegExp(`[\\s\\S]{1,${max}}(?=\\s|$)|[\\s\\S]{1,${max}}`, 'g')) ?? []) push(bit.trim(), ' ');
    }
  }
  if (cur) out.push(cur);
  return out.filter((x) => x.trim());
}
/**
 * Lo que se manda por cada respuesta: un mensaje con botones solo si su texto cabe; si no (un resumen largo), el texto
 * entero en mensajes normales y luego los botones con el último párrafo (o una pregunta corta). Antes se cortaba.
 */
export function plan(r: Reply, ask: string): Array<{ text: string; buttons?: Reply['buttons'] }> {
  if (!r.buttons?.length) return chunks(r.text).map((text) => ({ text }));
  if (r.text.length <= BUTTON_BODY_MAX) return [{ text: r.text, buttons: r.buttons }];
  const paras = r.text.split(/\n{2,}/);
  const last = paras.length > 1 && paras[paras.length - 1]!.length <= BUTTON_BODY_MAX ? paras.pop()! : null;
  return [...chunks(paras.join('\n\n')).map((text) => ({ text })), { text: last ?? ask, buttons: r.buttons }];
}
/** Lo que llegó, para el registro (docs/APRENDIZAJE.md). */
const kindOf = (x: Incoming) => (x.kind === 'text' && x.forwarded ? 'forwarded' : x.kind === 'audio' && x.forwarded ? 'forwarded-audio' : x.kind);
function textOf(x: Incoming): string {
  if (x.kind === 'text' || x.kind === 'contact') return x.text;
  if (x.kind === 'audio') return x.text ?? '';
  if (x.kind === 'button') return x.id;
  if (x.kind === 'image') return [x.caption, ...(x.lines ?? [])].filter(Boolean).join('\n');
  return '';
}
async function send(wa: WhatsApp, phoneId: string, to: string, r: Reply, ask: string) {
  for (const m of plan(r, ask)) {
    if (m.buttons?.length && wa.sendButtons) await wa.sendButtons(phoneId, to, m.text, m.buttons);
    else if (wa.sendText) await wa.sendText(phoneId, to, m.text);
  }
}

/**
 * Los nombres que suelen salir en sus audios, para Whisper: su espacio, su nombre y sus empresas más recientes
 * (Teresa: «SciScreen» y «Mariategui» salían mal escritos). Si algo falla, sin pista.
 */
async function vocabulary(d: AssistantDeps, admin: NonNullable<Awaited<ReturnType<AssistantDeps['actAs']>>>, tenantId: string): Promise<string> {
  const [space, mine] = await Promise.all([
    d.db.tenantNames([tenantId]).then((x) => x[tenantId] ?? '').catch(() => ''),
    admin.accounts.list({ scope: 'mine', limit: 40 }).then((r) => r.items.map((a) => a.name)).catch(() => [] as string[]),
  ]);
  return [space, admin.session.displayName ?? '', ...mine.slice(0, 30)].filter(Boolean).join(', ');
}

export type AssistantResult = 'handled' | 'duplicate' | 'not_member';
export function processAssistant(d: AssistantDeps, phoneId: string, member: Member, m: Inbound): Promise<AssistantResult> {
  // Lo que cueste (audio, IA) es de su espacio y de quien escribe (docs/COSTES.md).
  return withUsageScope({ tenantId: member.tenantId, userId: member.userId }, () => processInScope(d, phoneId, member, m));
}
async function processInScope(d: AssistantDeps, phoneId: string, member: Member, m: Inbound): Promise<AssistantResult> {
  const { tenantId, userId } = member;
  const first = await d.db.get(tenantId, userId);
  if (m.id && first.seen.includes(m.id)) return 'duplicate';
  const admin = await d.actAs(tenantId, userId);
  if (!admin) return 'not_member';
  const locale = (await d.db.userLocale(userId).catch(() => null)) ?? 'es';
  const T0 = assistantMessages[locale as keyof typeof assistantMessages] ?? assistantMessages.es;
  // Respuesta inmediata (criterio de Cristian): «escribiendo…» nada más llegar, para que se sepa que está en ello y no
  // escriba más mientras; y con audios o capturas, que tardan, un aviso antes de ponerse.
  const typing = () => (m.id && d.wa?.typing ? d.wa.typing(phoneId, m.id).catch(() => undefined) : Promise.resolve());
  await typing();
  const slow = (m.kind === 'audio' && d.transcribe) || (m.kind === 'image' && d.screenshot);
  if (slow && d.wa?.sendText && m.mediaId) {
    await d.wa.sendText(phoneId, m.from, m.kind === 'audio' ? T0.listening : T0.reading).catch(() => undefined);
    await typing();
  }
  let incoming: Incoming;
  if (m.kind === 'button' && m.buttonId) incoming = { kind: 'button', id: m.buttonId };
  else if (m.kind === 'audio') {
    let text: string | null = null;
    if (d.transcribe && m.mediaId && d.wa?.media) {
      try { text = (await d.transcribe(await d.wa.media(m.mediaId), locale, await vocabulary(d, admin, tenantId))) || null; } catch (e) { console.warn('[assistant] audio', e instanceof Error ? e.message : e); }
    }
    incoming = { kind: 'audio', text, forwarded: !!m.forwarded };
  } else if (m.kind === 'image') {
    // Captura de una conversación: la conversación literal (quién dijo qué) y el nombre de arriba.
    let shot: Awaited<ReturnType<ScreenshotReader>> = null;
    if (d.screenshot && m.mediaId && d.wa?.media) {
      try { shot = await d.screenshot(await d.wa.media(m.mediaId)); } catch (e) { console.warn('[assistant] captura', e instanceof Error ? e.message : e); }
    }
    const T = assistantMessages[locale as keyof typeof assistantMessages] ?? assistantMessages.es;
    const caption = m.text && !/^\[image\]$/.test(m.text) ? m.text.trim() : '';
    incoming = shot?.isChat
      ? { kind: 'image', lines: shotText(shot, { us: T.shotUs, them: T.shotThem }), contact: shot.contact, caption, channel: shot.channel, ready: !!d.screenshot }
      : { kind: 'image', lines: null, contact: '', caption, channel: 'other', ready: !!d.screenshot };
  } else if (m.kind === 'contact') incoming = { kind: 'contact', text: m.text };
  else if (m.kind === 'other') incoming = { kind: 'other' };
  else incoming = { kind: 'text', text: m.text, forwarded: !!m.forwarded };

  const ops = opsFor(admin, { locale, now: d.now, editor: d.edits ?? null });
  // Varios reenviados llegan a la vez: si otro mensaje cambió el estado entre medias, se vuelve a leer (sin efectos aún).
  let conv = first;
  let r = await handle({ ops, now: d.now, locale }, incoming, conv.state);
  for (let i = 0; i < 3; i++) {
    if (await d.db.save(tenantId, userId, { state: r.state, seen: [...conv.seen, m.id].filter(Boolean), version: conv.version }, conv.version)) break;
    conv = await d.db.get(tenantId, userId);
    if (m.id && conv.seen.includes(m.id)) return 'duplicate';
    if ((incoming.kind === 'text' || incoming.kind === 'audio') && incoming.forwarded) r = await handle({ ops, now: d.now, locale }, incoming, conv.state);
  }
  const log: LogRow[] = [{ tenantId, userId, dir: 'in', kind: kindOf(incoming), text: textOf(incoming), step: conv.state.step,
    meta: { after: r.state.step, ...(incoming.kind === 'audio' && !incoming.text ? { transcribed: false } : {}) } }];
  if (d.wa) {
    for (const reply of r.replies) {
      try { await send(d.wa, phoneId, m.from, reply, T0.buttonsAsk); } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        console.error('[assistant] responder', error);
        log.push({ tenantId, userId, dir: 'error', kind: 'send', text: error.slice(0, 2000), step: r.state.step });
      }
    }
  }
  for (const reply of r.replies) log.push({ tenantId, userId, dir: 'out', kind: reply.buttons?.length ? 'buttons' : 'text', text: reply.text, step: r.state.step, meta: reply.buttons?.length ? { buttons: reply.buttons.map((b) => b.title) } : {} });
  // Lo que va después de contestar: investigar la empresa nueva (tarda) y mandar lo encontrado en otro mensaje.
  if (r.after?.research && ops.research) {
    const R = r.after.research;
    const T = assistantMessages[locale as keyof typeof assistantMessages] ?? assistantMessages.es;
    const found = await ops.research(R.id, R.hint ?? null).catch((e) => { console.warn('[assistant] investigar', e instanceof Error ? e.message : e); return null; });
    if (found) {
      const text = found.error && !found.place ? T.researchFailed(found.name, found.error) : found.place || found.summary || found.open ? T.researched(found.name, found) : T.researchNone(found.name);
      if (d.wa) { try { await send(d.wa, phoneId, m.from, { text }, T0.buttonsAsk); } catch (e) { console.error('[assistant] responder', e instanceof Error ? e.message : e); } }
      log.push({ tenantId, userId, dir: 'out', kind: 'text', text, step: r.state.step, meta: { research: true } });
    }
  }
  // Con hora de cada uno, en orden (lo que manda y luego lo que se le contesta).
  const t0 = Date.now();
  await logQuietly(d.learning ?? null, log.map((x, i) => ({ ...x, at: new Date(t0 + i).toISOString() })));
  return 'handled';
}
