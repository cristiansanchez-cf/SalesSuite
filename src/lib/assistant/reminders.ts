/**
 * Recordatorios por WhatsApp (docs/ASSISTANT.md §Recordatorios). Cada mañana (de 9:00 a 12:00 en su zona horaria), a
 * quien lo tenga activado en Mi cuenta: «Hoy tienes 3 seguimientos: Club Sol, …». Es lo de «Hoy» en sus empresas: lo
 * que se enfría (contestó y llevamos 3 días laborables sin hacer nada), lo vencido y lo de hoy. Para escribir primero,
 * WhatsApp exige una plantilla aprobada (Utility, Leads → Ajustes → WhatsApp). Si contesta que sí, el asistente le
 * manda una propuesta de mensaje por empresa (flow.ts).
 */
import type { AdminContext } from '../admin/auth';
import type { LeadSettings } from '../leads/types';
import type { WhatsApp } from '../leads/whatsapp';
import { toE164 } from '../leads/normalize';
import { msgLocale } from '../leads/templates';
import { localClock } from '../notify/daily';
import type { AssistantDb } from './db';
import type { HubConfig } from './hub-config';
import type { AgendaItem, ReminderItem } from './flow';
import { withUsageScope } from '../usage/meter';
import { learningStore, logQuietly } from '../learning/store';

export const REMIND_FROM = 9;
export const REMIND_TO = 12;
export const MAX_ITEMS = 5;

export interface ReminderMember { tenantId: string; userId: string; phone: string; name: string | null; locale: string | null; timezone: string }
export interface ReminderDb {
  members(): Promise<ReminderMember[]>;
  logged(days: string[]): Promise<Set<string>>;
  /** Quién ya recibió un recordatorio (con algo) esos días: «usuario|día». */
  sentUsers(days: string[]): Promise<Set<string>>;
  mark(userId: string, tenantId: string, day: string, items: number): Promise<void>;
}
import type { DeliveryStore } from './delivery';
export interface ReminderDeps {
  db: ReminderDb; assistant: AssistantDb; wa: WhatsApp | null; now: Date;
  settings(tenantId: string): Promise<LeadSettings | null>;
  actAs(tenantId: string, userId: string): Promise<AdminContext | null>;
  /**
   * Con el número del asistente (docs/ASSISTANT.md §Un número para todas las empresas): sale de ese número, con sus
   * plantillas, y como mucho uno al día por persona (de la empresa con la que trabajó la última vez, si tiene algo; si
   * no, de la primera que tenga). Queda elegida esa empresa, para que su «sí» vaya a ella.
   */
  hub?: HubConfig | null;
  /** Para seguir qué pasa con cada envío (wa_delivery). */
  delivery?: DeliveryStore | null;
}

type TodayList = Awaited<ReturnType<AdminContext['crm']['today']>>;
/** La agenda (hoy, mañana y esta semana), lo mismo que «¿Qué tengo para hoy?» y lo_de_hoy del MCP. */
export function agendaOf(t: TodayList): AgendaItem[] {
  return t.items.slice(0, 30).map((i) => ({ name: i.name, bucket: i.bucket as AgendaItem['bucket'], cooling: i.cooling, step: i.nextStep, at: i.nextStepAt, contact: i.contactName }));
}
/** Lo que toca hoy en sus empresas, en el orden de «Hoy», con lo justo para proponer el mensaje. */
export async function reminderItems(admin: AdminContext, list?: TodayList): Promise<ReminderItem[]> {
  const t = list ?? await admin.crm.today();
  return t.items.filter((i) => i.bucket === 'cooling' || i.bucket === 'overdue' || i.bucket === 'today').slice(0, MAX_ITEMS).map((i) => ({
    accountId: i.id, name: i.name, bucket: i.bucket as ReminderItem['bucket'], cooling: i.cooling, contactName: i.contactName, step: i.nextStep ?? null,
    channel: (i.nextChannel as string | null) ?? null, last: i.last ? { outcome: i.last.outcome, note: i.last.note?.slice(0, 600) ?? null, at: i.last.happenedAt } : null,
    facts: (i.facts ?? []).filter((f) => f.key).slice(0, 3).map((f) => f.text.slice(0, 200)),
  }));
}
const firstName = (n: string | null) => (n ?? '').trim().split(/\s+/)[0] || '';
/** «Club Sol, Sala Marina y 2 más». */
export function namesLine(names: string[], locale: string): string {
  const l = msgLocale(locale);
  const and = l === 'es' ? 'y' : l === 'fr' ? 'et' : 'and';
  const more = (n: number) => (l === 'es' ? `${n} más` : l === 'fr' ? `${n} autres` : `${n} more`);
  if (names.length <= 3) return names.length > 1 ? `${names.slice(0, -1).join(', ')} ${and} ${names.at(-1)}` : names[0] ?? '';
  return `${names.slice(0, 3).join(', ')} ${and} ${more(names.length - 3)}`;
}

const AG = {
  es: { today: 'hoy', tomorrow: 'mañana', week: 'esta semana', cooling: 'se enfría', overdue: 'atrasado', and: 'y', more: (n: number) => `${n} más` },
  en: { today: 'today', tomorrow: 'tomorrow', week: 'this week', cooling: 'cooling down', overdue: 'overdue', and: 'and', more: (n: number) => `${n} more` },
  fr: { today: "aujourd'hui", tomorrow: 'demain', week: 'cette semaine', cooling: 'refroidit', overdue: 'en retard', and: 'et', more: (n: number) => `${n} autres` },
};
/**
 * La agenda en una línea, para la plantilla (WhatsApp no deja saltos de línea en sus variables): «hoy: Club Sol
 * (llamar a Juan), Sala Marina (atrasado) · mañana: Ghecko · esta semana: La Parada (vie) y 2 más».
 */
/** Corta en palabra entera, con «…», si pasa de `max`. */
export function wordCut(t: string, max: number): string {
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > max * 0.5 ? cut.slice(0, sp) : cut).replace(/[\s,.;:·-]+$/u, '')}…`;
}
export function agendaLine(items: AgendaItem[], locale: string, max = 700, timeZone = 'Europe/Madrid'): string {
  const l = msgLocale(locale);
  const W = AG[l as keyof typeof AG] ?? AG.es;
  const tag = (i: AgendaItem) => {
    // Cortado en palabra entera y con «…» («Conseguir el lead de los promotores que hacen even» se leía mal).
    const step = i.step ? wordCut(i.step.replace(/\s+/g, ' ').trim(), 50) : '';
    const day = i.bucket === 'week' && i.at ? new Intl.DateTimeFormat(l === 'en' ? 'en-GB' : l === 'fr' ? 'fr-FR' : 'es-ES', { weekday: 'short', timeZone }).format(new Date(i.at)).replace('.', '') : '';
    const extra = [i.bucket === 'cooling' ? W.cooling : i.bucket === 'overdue' ? W.overdue : '', day, step].filter(Boolean).join(', ');
    return `${i.name}${extra ? ` (${extra})` : ''}`;
  };
  const group = (label: string, xs: AgendaItem[]) => {
    if (!xs.length) return '';
    const shown = xs.slice(0, 3).map(tag);
    return `${label}: ${shown.join(', ')}${xs.length > 3 ? ` ${W.and} ${W.more(xs.length - 3)}` : ''}`;
  };
  const line = [group(W.today, items.filter((i) => ['cooling', 'overdue', 'today'].includes(i.bucket))),
    group(W.tomorrow, items.filter((i) => i.bucket === 'tomorrow')), group(W.week, items.filter((i) => i.bucket === 'week'))].filter(Boolean).join(' · ');
  // Sin saltos ni tabuladores ni más de 4 espacios seguidos (Meta lo rechaza).
  const flat = line.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ');
  return wordCut(flat, max);
}
/** Meta no tiene esa plantilla (aún no se ha creado o aprobado): se usa la de antes. */
const noTemplate = (e: unknown) => /132001|does not exist|132000|template name/i.test(e instanceof Error ? e.message : String(e));

export interface ReminderResult { sent: number; empty: number; skipped: number; failed: number }
/** Qué ha pasado con el recordatorio de una persona (para «Probarlo ahora» en Mi cuenta). */
export type ReminderOutcome =
  | { status: 'sent'; items: number } | { status: 'empty'; told: boolean }
  | { status: 'no-number' } | { status: 'no-template' } | { status: 'no-phone' } | { status: 'skipped' }
  | { status: 'failed'; error: string };

/** El recordatorio de una persona en una empresa (lo usa el cron y «Probarlo ahora»). */
export async function remindOne(d: ReminderDeps, m: ReminderMember, day: string, settings?: Map<string, LeadSettings | null>): Promise<ReminderOutcome> {
  if (!d.wa) return { status: 'no-number' };
  const locale = msgLocale(m.locale ?? 'es');
  let phoneId: string | null;
  let template: string | undefined;
  let emptyTemplate: string | undefined;
  if (d.hub) {
    phoneId = d.hub.phoneId;
    template = d.hub.templates[locale] ?? d.hub.templates.es;
    emptyTemplate = d.hub.empty?.[locale] ?? d.hub.empty?.es;
  } else {
    const cache = settings ?? new Map<string, LeadSettings | null>();
    if (!cache.has(m.tenantId)) cache.set(m.tenantId, await d.settings(m.tenantId).catch(() => null));
    const s = cache.get(m.tenantId);
    phoneId = s?.whatsappPhoneId ?? null;
    template = s?.whatsappTemplates?.reminder?.[locale] ?? s?.whatsappTemplates?.reminder?.es;
  }
  // Sin número o sin plantilla aprobada no se puede escribir primero: se espera (sin apuntarlo como hecho).
  // El de Mi cuenta puede estar sin prefijo («699 00 01 11»): WhatsApp lo quiere completo.
  const to = toE164(m.phone, { locale: m.locale ?? 'es' });
  if (!phoneId) return { status: 'no-number' };
  if (!template) return { status: 'no-template' };
  if (!to) return { status: 'no-phone' };
  try {
    // Lo que cueste (la plantilla de WhatsApp) es de su espacio (docs/COSTES.md).
    return await withUsageScope({ tenantId: m.tenantId, userId: m.userId }, async (): Promise<ReminderOutcome> => {
      const admin = await d.actAs(m.tenantId, m.userId);
      if (!admin) return { status: 'skipped' };
      const list = await admin.crm.today({ week: true });
      const items = await reminderItems(admin, { ...list, items: list.items.filter((i) => i.bucket !== 'tomorrow' && i.bucket !== 'week') });
      const agenda = agendaOf(list);
      // La agenda (hoy, mañana, esta semana): con su plantilla, aunque hoy no haya nada. Si Meta aún no la tiene, la de
      // antes («hoy tienes N seguimientos»), solo si hay algo hoy.
      const agendaTpl = d.hub?.agenda?.[locale as keyof NonNullable<HubConfig['agenda']>] ?? d.hub?.agenda?.es;
      let sentAgenda: { id?: string | null } | null = null;
      if (agendaTpl && agenda.length) {
        try { sentAgenda = (await d.wa!.sendTemplate(phoneId!, to, agendaTpl, locale, [firstName(m.name) || '👋', agendaLine(agenda, locale, 700, m.timezone)])) ?? { }; }
        catch (e) { if (!noTemplate(e)) throw e; }
      }
      if (sentAgenda) {
        if (sentAgenda.id) await d.delivery?.track({ wamid: sentAgenda.id, tenantId: m.tenantId, userId: m.userId, kind: 'reminder' }).catch(() => {});
        const conv = await d.assistant.get(m.tenantId, m.userId);
        await d.assistant.save(m.tenantId, m.userId, { ...conv, state: { step: 'reminder', at: d.now.toISOString(), items, agenda } }, conv.version);
        await d.db.mark(m.userId, m.tenantId, day, agenda.length);
        if (d.hub) {
          const prev = await d.assistant.session(m.userId).catch(() => null);
          await d.assistant.saveSession(m.userId, { tenantId: m.tenantId, chosenAt: d.now.toISOString(), askedAt: null, pending: prev?.pending ?? [] });
        }
        await logQuietly(learningStore(), [{ tenantId: m.tenantId, userId: m.userId, dir: 'out', kind: 'template', text: `${agendaTpl}: ${agendaLine(agenda, locale, 700, m.timezone)}`, step: 'reminder' }]);
        return { status: 'sent', items: agenda.length };
      }
      if (!items.length) {
        // Nada pendiente: si hay plantilla para eso, se le dice («hoy no tienes nada pendiente»); si no, nada.
        if (emptyTemplate) {
          const sent = await d.wa!.sendTemplate(phoneId!, to, emptyTemplate, locale, [firstName(m.name) || '👋']);
          if (sent?.id) await d.delivery?.track({ wamid: sent.id, tenantId: m.tenantId, userId: m.userId, kind: 'reminder' }).catch(() => {});
        }
        await d.db.mark(m.userId, m.tenantId, day, 0);
        return { status: 'empty', told: !!emptyTemplate };
      }
      const sent = await d.wa!.sendTemplate(phoneId!, to, template!, locale, [firstName(m.name) || '👋', String(items.length), agendaLine(agenda, locale, 500, m.timezone) || namesLine(items.map((i) => i.name), locale)]);
      if (sent?.id) await d.delivery?.track({ wamid: sent.id, tenantId: m.tenantId, userId: m.userId, kind: 'reminder' }).catch(() => {});
      // La conversación queda esperando su «sí» (o lo que diga).
      const conv = await d.assistant.get(m.tenantId, m.userId);
      await d.assistant.save(m.tenantId, m.userId, { ...conv, state: { step: 'reminder', at: d.now.toISOString(), items, agenda } }, conv.version);
      await d.db.mark(m.userId, m.tenantId, day, items.length);
      if (d.hub) {
        // Su «sí» va a esta empresa: queda elegida para hoy.
        const prev = await d.assistant.session(m.userId).catch(() => null);
        await d.assistant.saveSession(m.userId, { tenantId: m.tenantId, chosenAt: d.now.toISOString(), askedAt: null, pending: prev?.pending ?? [] });
      }
      await logQuietly(learningStore(), [{ tenantId: m.tenantId, userId: m.userId, dir: 'out', kind: 'template', text: `${template}: ${items.map((i) => i.name).join(', ')}`, step: 'reminder' }]);
      return { status: 'sent', items: items.length };
    });
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    console.error('[reminders]', error);
    return { status: 'failed', error };
  }
}

export async function runReminders(d: ReminderDeps): Promise<ReminderResult> {
  const r: ReminderResult = { sent: 0, empty: 0, skipped: 0, failed: 0 };
  if (!d.wa) return r;
  const members = await d.db.members();
  if (!members.length) return r;
  const days = [...new Set(members.map((m) => localClock(d.now, m.timezone).day))];
  const logged = await d.db.logged(days);
  const settings = new Map<string, LeadSettings | null>();
  // Con el número del asistente: una persona, un recordatorio al día (de cualquiera de sus empresas).
  const userDay = d.hub ? await d.db.sentUsers(days) : new Set<string>();
  if (d.hub) {
    // Primero la empresa con la que trabajó la última vez.
    const last = new Map<string, string | null>();
    for (const u of new Set(members.map((m) => m.userId))) last.set(u, (await d.assistant.session(u).catch(() => null))?.tenantId ?? null);
    members.sort((a, b) => Number(last.get(b.userId) === b.tenantId) - Number(last.get(a.userId) === a.tenantId));
  }
  for (const m of members) {
    const { day, hour } = localClock(d.now, m.timezone);
    if (hour < REMIND_FROM || hour >= REMIND_TO || logged.has(`${m.userId}|${m.tenantId}|${day}`)) continue;
    if (d.hub && userDay.has(`${m.userId}|${day}`)) continue;
    const out = await remindOne(d, m, day, settings);
    if (out.status === 'sent') { r.sent++; if (d.hub) userDay.add(`${m.userId}|${day}`); }
    else if (out.status === 'empty') r.empty++;
    else if (out.status === 'failed') r.failed++;
    else r.skipped++;
  }
  return r;
}
