import { forgetting } from './shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AccountInsert, AccountsDb } from './db';
import type { CrmField, FieldType } from '../crm/fields';
import { paged } from '../crm/db-supabase';
import { DEFAULT_RULES, type Account, type AccountRef, type Eligibility, type Sweep, type TouchKind, type Zone, type ZoneKind } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;
function check<T>(res: { data: T; error: { message: string; code?: string } | null }): T {
  if (res.error) {
    // Las reglas de Postgres llegan como «permission denied» para que el servicio las traduzca.
    if (res.error.code === '42501') throw new Error(`permission denied: ${res.error.message}`);
    throw new Error(`[supabase] ${res.error.message}`);
  }
  return res.data;
}
// En la lista no va «Lo que sabemos» (puede ser largo): solo al abrir una empresa.
const ACCOUNT_COLS = 'id, tenant_id, name, zone_id, segment_id, address, external_ref, notes, status, blocked_reason, owner_id, claimed_until, last_touch_at, last_touch_by, won_at, won_by, won_dossier_id, created_by, created_at, fields, parent_id, tags, import_id, phone, email, instagram, facebook, linkedin, website, maps_url, tiktok, music_url, legal_name, tax_id, next_step, next_step_at, next_contact_id, next_channel, qualification, place_id, hours, lat, lng, place_status, place_at, place_rating, place_reviews, place_photo, place_filled, kind, discarded_at, discard_reason, discard_note, ai_research_at';
// Índice ligero (AccountRef): lo justo para buscar, agrupar y ver duplicados entre todas las del espacio.
const REF_COLS = 'id, tenant_id, name, kind, parent_id, zone_id, segment_id, place_id, owner_id, tags, qualification, discarded_at, tax_id, legal_name';
const toRef = (r: Row): AccountRef => ({
  id: r.id, tenantId: r.tenant_id, name: r.name, kind: (r.kind ?? 'company') as Account['kind'], parentId: r.parent_id ?? null, zoneId: r.zone_id ?? null,
  segmentId: r.segment_id ?? null, placeId: r.place_id ?? null, ownerId: r.owner_id ?? null, tags: r.tags ?? [], qualification: r.qualification ?? {},
  discardedAt: r.discarded_at ?? null, taxId: r.tax_id ?? null, legalName: r.legal_name ?? null,
});
const toAccount = (r: Row): Account => ({
  id: r.id, tenantId: r.tenant_id, name: r.name, zoneId: r.zone_id, segmentId: r.segment_id, address: r.address, externalRef: r.external_ref,
  notes: r.notes, status: r.status, blockedReason: r.blocked_reason, ownerId: r.owner_id, claimedUntil: r.claimed_until, lastTouchAt: r.last_touch_at,
  lastTouchBy: r.last_touch_by, wonAt: r.won_at, wonBy: r.won_by, wonDossierId: r.won_dossier_id, createdBy: r.created_by, createdAt: r.created_at,
  fields: r.fields ?? {}, parentId: r.parent_id ?? null, tags: r.tags ?? [], importId: r.import_id ?? null,
  phone: r.phone ?? null, email: r.email ?? null, instagram: r.instagram ?? null, facebook: r.facebook ?? null, linkedin: r.linkedin ?? null, website: r.website ?? null, mapsUrl: r.maps_url ?? null, tiktok: r.tiktok ?? null, musicUrl: r.music_url ?? null, legalName: r.legal_name ?? null, taxId: r.tax_id ?? null,
  nextStep: r.next_step ?? null, nextStepAt: r.next_step_at ?? null, nextContactId: r.next_contact_id ?? null, nextChannel: r.next_channel ?? null,
  qualification: r.qualification ?? {},
  placeId: r.place_id ?? null, hours: r.hours ?? null, lat: r.lat ?? null, lng: r.lng ?? null, placeStatus: r.place_status ?? null, placeAt: r.place_at ?? null,
  placeRating: r.place_rating == null ? null : Number(r.place_rating), placeReviews: r.place_reviews ?? null, placePhoto: r.place_photo ?? null, placeFilled: (r.place_filled ?? null) as Record<string, string> | null,
  kind: (r.kind ?? 'company') as Account['kind'], discardedAt: r.discarded_at ?? null, discardReason: (r.discard_reason ?? null) as Account['discardReason'], discardNote: r.discard_note ?? null,
  aiResearchAt: r.ai_research_at ?? null,
  facts: Array.isArray(r.facts) ? (r.facts as Account['facts']) : [],
});
const CONTACT_COLS = { phone: 'phone', email: 'email', instagram: 'instagram', facebook: 'facebook', linkedin: 'linkedin', website: 'website', mapsUrl: 'maps_url', tiktok: 'tiktok', musicUrl: 'music_url', legalName: 'legal_name', taxId: 'tax_id' } as const;
const contactRow = (c: AccountInsert['contact']) => Object.fromEntries(Object.entries(CONTACT_COLS).filter(([k]) => c?.[k as keyof typeof CONTACT_COLS] !== undefined).map(([k, col]) => [col, c![k as keyof typeof CONTACT_COLS]]));
const toField = (r: Row): CrmField => ({
  id: r.id, tenantId: r.tenant_id, key: r.key, label: r.label, type: r.type as FieldType, options: r.options ?? [], group: r.grp, position: r.position,
  help: r.help, required: r.required, inList: r.in_list, filterable: r.filterable, segments: r.segments ?? [], archivedAt: r.archived_at,
  target: r.target ?? 'account', tags: r.tags ?? [], isStage: r.is_stage ?? false,
});
const accountRow = (t: string, a: AccountInsert) => ({
  tenant_id: t, name: a.name, zone_id: a.zoneId, segment_id: a.segmentId, address: a.address, external_ref: a.externalRef, notes: a.notes,
  owner_id: a.ownerId ?? null, fields: a.fields ?? {}, ...(a.kind ? { kind: a.kind } : {}), parent_id: a.parentId ?? null, tags: a.tags ?? [], import_id: a.importId ?? null,
  ...contactRow(a.contact),
});
const toSweep = (r: Row): Sweep => ({ id: r.id, tenantId: r.tenant_id, query: r.query, zoneId: r.zone_id ?? null, zoneLabel: r.zone_label ?? '', segmentId: r.segment_id ?? null,
  results: Array.isArray(r.results) ? r.results : [], found: r.found ?? 0, imported: r.imported ?? {}, createdBy: r.created_by ?? null, createdAt: r.created_at });
const SWEEP_LIST = 'id, tenant_id, query, zone_id, zone_label, segment_id, found, imported, created_by, created_at';
const toZone = (r: Row): Zone => ({ id: r.id, tenantId: r.tenant_id, parentId: r.parent_id, name: r.name, kind: r.kind as ZoneKind, position: r.position, lat: r.lat ?? null, lng: r.lng ?? null });
/** Búsqueda por nombre sin comodines del usuario. */
const like = (q: string) => `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;

export function supabaseAccountsDb(sb: SupabaseClient): AccountsDb {
  return forgetting<AccountsDb>({
    async listZones(t) { return (check(await sb.from('zone').select('*').eq('tenant_id', t)) ?? []).map(toZone); },
    async bumpUsage(t, kind, limit) { return !!check(await sb.rpc('bump_usage', { p_tenant: t, p_kind: kind, p_limit: limit })); },
    async bumpResearch(t, userLimit, tenantLimit) {
      const r = await sb.rpc('bump_research', { p_tenant: t, p_user_limit: userLimit, p_tenant_limit: tenantLimit });
      // Sin la migración aún: se deja investigar (el tope general de IA sigue).
      if (r.error && /bump_research|does not exist|schema cache/i.test(r.error.message)) return 'ok';
      const v = check(r) as string;
      return v === 'user' || v === 'tenant' ? v : 'ok';
    },
    async aiLimits(t) {
      const r = await sb.rpc('ai_limits', { p_tenant: t });
      if (r.error && /ai_limits|tenant_limits|usage_event|does not exist|schema cache/i.test(r.error.message)) return null;
      const x = ((check(r) ?? []) as Array<Record<string, unknown>>)[0];
      return x ? { aiPerUserDay: Number(x.ai_per_user_day), aiMonthUsd: x.ai_month_usd == null ? null : Number(x.ai_month_usd), monthUsd: Number(x.month_usd ?? 0) } : null;
    },
    async clearZoneLocations(t) {
      return (check(await sb.from('zone').update({ lat: null, lng: null }).eq('tenant_id', t).not('lat', 'is', null).select('id')) ?? []).length;
    },
    async setZoneLocation(id, lat, lng) { return (check(await sb.from('zone').update({ lat, lng }).eq('id', id).select('id')) ?? []).length > 0; },
    async saveZone(t, z, id) {
      const row = { tenant_id: t, parent_id: z.parentId, name: z.name, kind: z.kind, position: z.position };
      if (id) {
        const rows = check(await sb.from('zone').update(row).eq('id', id).select('id')) ?? [];
        if (!rows.length) throw new Error('permission denied: zona');
        return id;
      }
      return (check(await sb.from('zone').insert(row).select('id').single()) as Row).id;
    },
    async deleteZone(id) { return (check(await sb.from('zone').delete().eq('id', id).select('id')) ?? []).length > 0; },
    async ensureZonePath(t, path) {
      return check(await sb.rpc('zone_ensure', { p_tenant: t, p_path: path.map((z) => ({ name: z.name, kind: z.kind })) })) as string;
    },
    async insertZones(t, rows) {
      if (!rows.length) return [];
      return (check(await sb.from('zone').insert(rows.map((z) => ({ tenant_id: t, parent_id: z.parentId, name: z.name, kind: z.kind, position: z.position }))).select('id')) ?? []).map((r: Row) => r.id);
    },
    async listAssignments(t) {
      return (check(await sb.from('membership_zone').select('user_id, zone_id').eq('tenant_id', t)) ?? []).map((r: Row) => ({ userId: r.user_id, zoneId: r.zone_id }));
    },
    async setAssignments(t, userId, zoneIds) {
      check(await sb.from('membership_zone').delete().eq('tenant_id', t).eq('user_id', userId));
      if (zoneIds.length) check(await sb.from('membership_zone').insert(zoneIds.map((zone_id) => ({ tenant_id: t, user_id: userId, zone_id }))));
    },
    async getRules(t) {
      const r = check(await sb.from('account_rules').select('*').eq('tenant_id', t).maybeSingle()) as Row | null;
      return r ? { claimDays: r.claim_days, strictZones: r.strict_zones, requireAccount: r.require_account } : DEFAULT_RULES;
    },
    async saveRules(t, r) {
      check(await sb.from('account_rules').upsert({ tenant_id: t, claim_days: r.claimDays, strict_zones: r.strictZones, require_account: r.requireAccount, updated_at: new Date().toISOString() }));
    },
    async listAccounts(t, f) {
      return (await paged(() => {
        let q = sb.from('account').select(ACCOUNT_COLS).eq('tenant_id', t);
        if (f.ids) q = q.in('id', f.ids.length ? f.ids : ['00000000-0000-0000-0000-000000000000']);
        if (f.zoneIds) q = q.in('zone_id', f.zoneIds.length ? f.zoneIds : ['00000000-0000-0000-0000-000000000000']);
        if (f.noZone) q = q.is('zone_id', null);
        if (f.ownerId) q = q.eq('owner_id', f.ownerId);
        if (f.status) q = q.eq('status', f.status);
        if (f.parentId) q = q.eq('parent_id', f.parentId);
        if (f.tag) q = q.contains('tags', [f.tag]);
        if (f.q?.trim()) q = q.ilike('name', like(f.q.trim()));
        return q.order('name').order('id');
      }, f.limit)).map(toAccount);
    },
    async withPlans(t, ownerId) {
      let q = sb.from('account').select('id, facts').eq('tenant_id', t).contains('facts', [{ kind: 'plan' }]);
      if (ownerId) q = q.eq('owner_id', ownerId);
      return (check(await q.limit(2000)) as Row[]).map((r) => ({ id: r.id as string, facts: Array.isArray(r.facts) ? (r.facts as Account['facts']) : [] }));
    },
    async listAccountIndex(t, limit) {
      return (await paged(() => sb.from('account').select(REF_COLS).eq('tenant_id', t).order('name').order('id'), limit)).map(toRef);
    },
    async getAccount(id) {
      const r = check(await sb.from('account').select(`${ACCOUNT_COLS}, facts`).eq('id', id).maybeSingle());
      return r ? toAccount(r) : null;
    },
    async insertAccount(t, a) {
      const r = check(await sb.from('account').insert(accountRow(t, a)).select('id').single()) as Row;
      return r.id;
    },
    async insertAccounts(t, rows) {
      const ids: string[] = [];
      for (let i = 0; i < rows.length; i += 300) {
        ids.push(...(check(await sb.from('account').insert(rows.slice(i, i + 300).map((a) => accountRow(t, a))).select('id')) ?? []).map((r: Row) => r.id));
      }
      return ids;
    },
    async deleteAccountsByImport(importId) {
      return (check(await sb.from('account').delete().eq('import_id', importId).select('id')) ?? []).length;
    },
    async updateAccount(id, p) {
      const patch: Row = {};
      if (p.name !== undefined) patch.name = p.name;
      if (p.zoneId !== undefined) patch.zone_id = p.zoneId;
      if (p.segmentId !== undefined) patch.segment_id = p.segmentId;
      if (p.address !== undefined) patch.address = p.address;
      if (p.externalRef !== undefined) patch.external_ref = p.externalRef;
      if (p.notes !== undefined) patch.notes = p.notes;
      if (p.status !== undefined) patch.status = p.status;
      if (p.blockedReason !== undefined) patch.blocked_reason = p.blockedReason;
      if (p.ownerId !== undefined) patch.owner_id = p.ownerId;
      if (p.claimedUntil !== undefined) patch.claimed_until = p.claimedUntil;
      if (p.fields !== undefined) patch.fields = p.fields;
      if (p.parentId !== undefined) patch.parent_id = p.parentId;
      if (p.tags !== undefined) patch.tags = p.tags;
      if (p.facts !== undefined) patch.facts = p.facts;
      Object.assign(patch, contactRow(p.contact));
      if (p.next !== undefined) Object.assign(patch, { next_step: p.next.step, next_step_at: p.next.at, next_contact_id: p.next.contactId, next_channel: p.next.channel });
      return (check(await sb.from('account').update(patch).eq('id', id).select('id')) ?? []).length > 0;
    },
    async mergeAccounts(keepId, dropId, o) {
      check(await sb.rpc('account_merge', { p_keep: keepId, p_drop: dropId, p_contacts: o.contactIds, p_links: o.linkIds, p_place: o.place }));
    },
    async deleteAccount(id) { return (check(await sb.from('account').delete().eq('id', id).select('id')) ?? []).length > 0; },
    async touch(id, kind, note) {
      return check(await sb.rpc('account_touch', { p_account: id, p_kind: kind, p_note: note })) as Eligibility;
    },
    async listTouches(accountId, limit) {
      return (check(await sb.from('account_touch').select('*').eq('account_id', accountId).order('created_at', { ascending: false }).limit(limit)) ?? [])
        .map((r: Row) => ({ id: r.id, accountId: r.account_id, userId: r.user_id, kind: r.kind as TouchKind, note: r.note, createdAt: r.created_at }));
    },
    async preview(accountId) { return check(await sb.rpc('account_eligibility_preview', { p_account: accountId })) as Eligibility; },
    async listFields(t) {
      return (check(await sb.from('crm_field').select('*').eq('tenant_id', t).order('position').order('label')) ?? []).map(toField);
    },
    async saveField(t, f, id) {
      const row = { tenant_id: t, key: f.key, label: f.label, type: f.type, options: f.options, grp: f.group, position: f.position, help: f.help,
        required: f.required, in_list: f.inList, filterable: f.filterable, segments: f.segments,
        target: f.target, tags: f.tags, is_stage: f.isStage };
      if (id) {
        const rows = check(await sb.from('crm_field').update(row).eq('id', id).select('id')) ?? [];
        if (!rows.length) throw new Error('permission denied: Solo un admin del espacio');
        return id;
      }
      return (check(await sb.from('crm_field').insert(row).select('id').single()) as Row).id;
    },
    async deleteField(id) {
      return (check(await sb.from('crm_field').delete().eq('id', id).select('id')) ?? []).length > 0;
    },
    async qualify(id, q) { check(await sb.rpc('account_qualify', { p_account: id, p_qualification: q })); },
    async classify(id, kind, reason, note) { check(await sb.rpc('account_classify', { p_account: id, p_kind: kind, p_reason: reason, p_note: note })); },
    async classifyMany(t, rows) { return (check(await sb.rpc('crm_classify_accounts', { p_tenant: t, p_rows: rows })) as number) ?? 0; },
    async research(id, d) { check(await sb.rpc('account_research', { p_account: id, p_data: d })); },
    async saveAiResearch(id, d, fill) { check(await sb.rpc('account_ai_research', { p_account: id, p_data: d, p_fill: fill ?? null })); },
    async getAiResearch(id) {
      const r = check(await sb.from('account').select('ai_research').eq('id', id).maybeSingle()) as Row | null;
      return r?.ai_research ?? null;
    },
    async moveAccounts(t, moves) {
      const rows = moves.map((m) => ({ id: m.id, zone: m.zoneId, notes: m.notes, tags: m.tags }));
      return (check(await sb.rpc('crm_move_accounts', { p_tenant: t, p_moves: rows })) as number) ?? 0;
    },
    async saveFix(t, f) { return (check(await sb.from('crm_fix').insert({ tenant_id: t, kind: f.kind, summary: f.summary, undo: f.undo }).select('id').single()) as Row).id; },
    async listFixes(t, kind) {
      return ((check(await sb.from('crm_fix').select('id, kind, summary, undo, created_at, undone_at').eq('tenant_id', t).eq('kind', kind).order('created_at', { ascending: false }).limit(20)) ?? []) as Row[])
        .map((r) => ({ id: r.id, kind: r.kind, summary: r.summary ?? {}, undo: r.undo ?? {}, createdAt: r.created_at, undoneAt: r.undone_at ?? null }));
    },
    async markFixUndone(id) {
      return (check(await sb.from('crm_fix').update({ undone_at: new Date().toISOString() }).eq('id', id).is('undone_at', null).select('id')) ?? []).length > 0;
    },
    async saveSweep(t, w) {
      return (check(await sb.from('crm_sweep').insert({ tenant_id: t, query: w.query, zone_id: w.zoneId, zone_label: w.zoneLabel, segment_id: w.segmentId, results: w.results }).select('id').single()) as Row).id;
    },
    async listSweeps(t, limit) {
      return ((check(await sb.from('crm_sweep').select(SWEEP_LIST).eq('tenant_id', t).order('created_at', { ascending: false }).limit(limit)) ?? []) as Row[]).map(toSweep);
    },
    async getSweep(id) {
      const r = check(await sb.from('crm_sweep').select(`${SWEEP_LIST}, results`).eq('id', id).maybeSingle()) as Row | null;
      return r ? toSweep(r) : null;
    },
    async markSwept(id, imported) {
      const r = check(await sb.from('crm_sweep').select('imported').eq('id', id).maybeSingle()) as Row | null;
      if (!r) return false;
      return (check(await sb.from('crm_sweep').update({ imported: { ...(r.imported ?? {}), ...imported } }).eq('id', id).select('id')) ?? []).length > 0;
    },
    async getKinds(t) {
      const r = check(await sb.from('crm_settings').select('kinds').eq('tenant_id', t).maybeSingle()) as Row | null;
      return r?.kinds ?? null;
    },
    async saveKinds(t, kinds) {
      const r = check(await sb.from('crm_settings').select('tenant_id').eq('tenant_id', t).maybeSingle()) as Row | null;
      if (r) check(await sb.from('crm_settings').update({ kinds, updated_at: new Date().toISOString() }).eq('tenant_id', t));
      else check(await sb.from('crm_settings').insert({ tenant_id: t, kinds }));
    },
    async getPriorityWeights(t) {
      const r = check(await sb.from('crm_settings').select('priority_weights').eq('tenant_id', t).maybeSingle()) as Row | null;
      return r?.priority_weights ?? null;
    },
    async getFeatures(t) {
      // Sin la tabla aún (migración 20270121) o sin fila: nada activado.
      const r = await sb.from('tenant_feature').select('decks').eq('tenant_id', t).maybeSingle();
      return { decks: !r.error && !!(r.data as Row | null)?.decks };
    },
    async getQualPack(t) {
      const r = check(await sb.from('crm_settings').select('qualification').eq('tenant_id', t).maybeSingle()) as Row | null;
      return r?.qualification ?? null;
    },
    async getResearchFocus(t) {
      const r = check(await sb.from('crm_settings').select('research').eq('tenant_id', t).maybeSingle()) as Row | null;
      return r?.research ?? null;
    },
    async saveResearchFocus(t, v) {
      check(await sb.from('crm_settings').upsert({ tenant_id: t, research: v, updated_at: new Date().toISOString() }));
    },
    async savePriorityWeights(t, w) {
      check(await sb.from('crm_settings').upsert({ tenant_id: t, priority_weights: w, updated_at: new Date().toISOString() }));
    },
    async archiveField(id, archived) {
      return (check(await sb.from('crm_field').update({ archived_at: archived ? new Date().toISOString() : null }).eq('id', id).select('id')) ?? []).length > 0;
    },
    async decide(dossierId, decision) {
      return (check(await sb.from('dossier').update({ account_decision: decision }).eq('id', dossierId).select('id')) ?? []).length > 0;
    },
  });
}
