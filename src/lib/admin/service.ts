/**
 * Reglas de negocio de la consola (una sola implementación para demo y Supabase).
 * Permisos: rep → sus dossiers; admin → todos los del tenant. En Supabase la RLS los
 * vuelve a aplicar (defensa en profundidad); aquí además se exige que el dossier sea
 * del tenant del Host aunque el usuario pertenezca a varios.
 */
import { cleanPicks, listPrice } from '../crm/packages';
import { applyTranslations, overrideTexts, type TextTranslator } from '../i18n/translate';
import { isText } from '../i18n/content';
import { resolveItemPrice, resolveTotal } from '../pricing';
import { needsRebalance, rankBetween, rankForMove, rebalance } from '../rank';
import type { PublicDossier, RenderItem } from '../types';
import { resolveItem } from '../../modules/resolve';
import type { AdminDb, AssetStore } from './db';
import { createMediaService } from './media';
import { can } from './permissions';
import { paymentUrl } from './payment';
import { inTeam } from '../org/scope';
import { effectiveAnswers, planProposal } from '../proposal/preset';
import { inheritedAnswers, inheritedStyle, pickSegment, type AccountFacts } from '../proposal/from-account';
import { localizeError } from '../i18n/errors';
import { requestLocale } from '../i18n/request';
import { builderOpSchema, dossierPatchSchema, type BuilderOpInput, type CreateDossierInput } from './ops';
import type { AdminSession, BuilderItem, BuilderState, CatalogVersion, DossierRecord, DossierSummary, ItemRecord } from './types';

/** `message` va en español; sale en el idioma de quien hace la petición (src/lib/i18n/errors.ts). */
export class AdminError extends Error {
  constructor(public status: 400 | 403 | 404 | 409 | 422 | 501 | 503, message: string, public details?: string[]) {
    super(localizeError(message, requestLocale()));
  }
}

const MAX_OVERRIDES_BYTES = 20_000;

/** Rank nuevo o NaN si no hay hueco (vecinos con la misma position) → hay que rebalancear. */
function tryRank(fn: () => number): number {
  try { return fn(); } catch { return NaN; }
}
const mustRebalance = (positions: number[], next: number) => Number.isNaN(next) || needsRebalance([...positions, next]);

export const toRenderItem = (i: ItemRecord): RenderItem => ({
  id: i.id,
  position: i.position,
  blockType: i.blockType,
  moduleKey: i.moduleKey,
  defaultProps: i.defaultProps,
  propOverrides: i.propOverrides,
  defaultPrice: i.defaultPrice,
  priceOverride: i.priceOverride,
  currency: i.currency,
});

/** Lo que pone setPackages en la diapositiva «Paquetes» (no se cambia a mano). */
const PACKAGE_SNAP_KEYS = ['packages', 'currency', 'period', 'total', 'listTotal', 'tier'] as const;

/** Un bloque de deck de inversión (docs/DECKS.md): los de tipo deck-*. */
export const isDeckBlock = (blockType: string) => blockType.startsWith('deck-');
/** Lo que se puede poner en un deck: sus bloques y los de las propuestas (la parte interactiva del producto), sin precios. */
const NOT_IN_DECKS = new Set(['pricing-card', 'packages-offer']);
export const fitsKind = (blockType: string, kind: 'proposal' | 'deck' | undefined) =>
  kind === 'deck' ? !NOT_IN_DECKS.has(blockType) : !isDeckBlock(blockType);
/** El orden de un deck nuevo: el de siempre (portada, problema… ronda); lo demás, por nombre, al final. */
const DECK_ORDER = ['deck-portada', 'deck-problema', 'deck-solucion', 'deck-mercado', 'deck-traccion', 'deck-oportunidad', 'deck-modelo', 'deck-competencia', 'deck-equipo', 'deck-ronda', 'deck-ventajas', 'deck-contacto'];
/** Se añaden a mano a un deck, no salen en uno nuevo (lib/decks/starter.ts → deckExtras). */
const DECK_EXTRAS = new Set(['deck-casos', 'deck-ciclo', 'deck-embudo', 'deck-competencia-tabla', 'deck-calculadora', 'deck-receta', 'deck-paquetes']);
export function deckBlocks(latest: Map<string, CatalogVersion>): CatalogVersion[] {
  const rank = (c: CatalogVersion) => { const i = DECK_ORDER.indexOf(c.moduleKey); return i < 0 ? DECK_ORDER.length : i; };
  return [...latest.values()].filter((c) => isDeckBlock(c.blockType) && !DECK_EXTRAS.has(c.moduleKey)).sort((a, b) => rank(a) - rank(b) || a.moduleName.localeCompare(b.moduleName, 'es'));
}

export function toPublicDossier(d: DossierRecord, items: ItemRecord[]): PublicDossier {
  return {
    id: d.id,
    tenantId: d.tenantId,
    title: d.title,
    prospectName: d.prospectName,
    prospectCompany: d.prospectCompany,
    locale: d.locale,
    priceMode: d.priceMode,
    totalPrice: d.totalPrice,
    currency: d.currency,
    themeOverride: null,
    discount: d.discount,
    media: d.clientMedia ?? {},
    items: items.filter((i) => i.visible).sort((a, b) => a.position - b.position).map(toRenderItem),
  };
}

export function latestByModule(catalog: CatalogVersion[]): Map<string, CatalogVersion> {
  const m = new Map<string, CatalogVersion>();
  for (const v of catalog) {
    const cur = m.get(v.moduleId);
    if (!cur || v.version > cur.version) m.set(v.moduleId, v);
  }
  return m;
}

export function createAdminService(db: AdminDb, s: AdminSession, opts: { defaultLocale?: string; now?: () => Date; assets?: AssetStore } = {}) {
  const now = opts.now ?? (() => new Date());
  // Gerente de delegación: solo las de su equipo (= RLS de 20261026000000_org.sql).
  const canEdit = (d: DossierRecord) => (can(s.role).editAllDossiers && inTeam(s, d.authorId)) || d.authorId === s.userId;
  const isPartner = s.role === 'partner';
  /** Comercial y gerente: el precio sale de una tarifa (docs/COMMISSIONS.md §Tarifas). */
  const pricesFromOptions = s.role === 'rep' || s.role === 'lead';
  const PRICE_FROM_OPTIONS = 'El precio lo fija tu empresa: elige una tarifa';
  const PRICES_LOCKED = 'Los precios de tus cuentas los gestiona la empresa';

  /** Cuenta de colaborador del dossier (el admin ve la política; el colaborador, la suya). */
  async function partnerAccountOf(d: DossierRecord): Promise<BuilderState['partnerAccount']> {
    if (!d.partnerAccountId) return null;
    const list = isPartner ? s.partner?.accounts ?? [] : can(s.role).manageTeam ? await db.listPartnerAccounts(s.tenantId) : [];
    const a = list.find((x) => x.id === d.partnerAccountId);
    return a ? { id: a.id, name: a.name, pricePolicy: a.pricePolicy, priceAdjustPct: isPartner ? null : a.priceAdjustPct, notes: a.notes } : null;
  }

  async function load(id: string): Promise<DossierRecord> {
    const d = await db.getDossier(id);
    if (!d || d.tenantId !== s.tenantId || (s.team && d.authorId && !inTeam(s, d.authorId))) throw new AdminError(404, 'Dossier no encontrado');
    return d;
  }

  async function loadEditable(id: string): Promise<DossierRecord> {
    const d = await load(id);
    if (!canEdit(d)) throw new AdminError(403, 'Solo el autor o un admin puede editar este dossier');
    return d;
  }

  const sorted = (items: ItemRecord[]) => [...items].sort((a, b) => a.position - b.position);

  async function items(dossierId: string) {
    return sorted(await db.listItems([dossierId]));
  }

  function itemOf(list: ItemRecord[], itemId: string): ItemRecord {
    const it = list.find((i) => i.id === itemId);
    if (!it) throw new AdminError(404, 'Módulo no encontrado en este dossier');
    return it;
  }

  /** Inserta un módulo en la posición idx (al final si no se dice); devuelve el id del item. */
  async function insertAt(id: string, moduleVersionId: string, index?: number): Promise<string> {
    const list = await items(id);
    const idx = Math.min(index ?? list.length, list.length);
    let position = tryRank(() => rankBetween(list[idx - 1]?.position ?? null, list[idx]?.position ?? null));
    if (mustRebalance(list.map((i) => i.position), position)) {
      const pos = rebalance(list.length + 1);
      await db.updateItemPositions(list.map((it, k) => ({ id: it.id, position: pos[k < idx ? k : k + 1] })));
      position = pos[idx];
    }
    return db.insertItem({ dossierId: id, moduleVersionId, position });
  }

  async function assertWrote(ok: boolean | unknown) {
    if (!ok) throw new AdminError(403, 'Sin permiso para esta operación');
  }

  async function getState(id: string): Promise<BuilderState> {
    const d = await load(id);
    const [list, catalog, links, contacts, partnerAccount, options] = await Promise.all([
      items(id), db.listCatalog(s.tenantId), db.listLinks([id]), db.listContacts([id]), partnerAccountOf(d),
      isPartner ? Promise.resolve([]) : db.listPriceOptions(s.tenantId).catch(() => []),
    ]);
    const products = isPartner || !db.listProducts ? [] : (await db.listProducts(s.tenantId).catch(() => [])).filter((p) => p.active);
    const templates = d.segmentId ? await db.listProposalTemplates(s.tenantId, d.segmentId).catch(() => []) : [];
    // Las del sector de la propuesta, primero.
    const priceOptions = options.filter((o) => o.active || o.id === d.priceOptionId)
      .sort((a, b) => Number(b.segmentId === d.segmentId && !!d.segmentId) - Number(a.segmentId === d.segmentId && !!d.segmentId) || a.position - b.position);
    const chosen = d.priceOptionId ? options.find((o) => o.id === d.priceOptionId) : undefined;
    const payUrl = chosen?.paymentLink ? paymentUrl(chosen.paymentLink, { dossierId: d.id, couponCode: d.discount?.code ?? null }) : null;
    // Los bloques del catálogo según lo que es: los de inversión (deck-*) solo en los decks, y al revés.
    const latest = latestByModule(catalog.filter((c) => fitsKind(c.blockType, d.kind)));
    const pub = toPublicDossier(d, list);
    const total = resolveTotal(pub);

    const built: BuilderItem[] = list.map((i) => {
      const l = latest.get(i.moduleId);
      const r = resolveItem(toRenderItem(i), pub, total);
      return {
        ...i,
        upgradeTo: l && l.version > i.version ? { versionId: l.versionId, version: l.version } : null,
        price: resolveItemPrice(i, d.priceMode, d.currency, d.locale),
        error: r.ok ? null : r.reason,
      };
    });

    const t = now().getTime();
    const blockers: string[] = [];
    if (!built.some((i) => i.visible)) blockers.push('Añade al menos un módulo visible');
    if (d.priceMode === 'total' && d.totalPrice == null) blockers.push('Indica el precio total (o cambia el modo de precio)');
    for (const i of built) if (i.visible && i.error) blockers.push(`«${i.moduleName}» tiene contenido inválido: ${i.error}`);

    return {
      dossier: d,
      items: built,
      catalog: [...latest.values()].sort((a, b) => a.moduleName.localeCompare(b.moduleName)),
      links: links
        .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
        .map((l) => ({
          ...l,
          state: !l.isActive ? 'revoked' : l.expiresAt && new Date(l.expiresAt).getTime() <= t ? 'expired' : 'active',
        })),
      total,
      canEdit: canEdit(d),
      contacts: contacts.sort((a, b) => a.position - b.position),
      publishBlockers: blockers,
      partnerAccount,
      pricesLocked: isPartner,
      priceOptions,
      payment: payUrl && chosen ? { url: payUrl, label: chosen.label } : null,
      customPrices: !isPartner && !pricesFromOptions,
      products,
      templates: templates.map((x) => ({ ...x, mine: x.createdBy === s.userId })),
    };
  }

  /** Las propuestas (por defecto) o los decks de inversión (docs/DECKS.md): nunca se mezclan. */
  /** Por defecto, las propuestas; `kind: 'deck'`, los decks de inversión (docs/DECKS.md); `'all'`, todo. */
  async function listDossiers(opts: { kind?: 'proposal' | 'deck' | 'all' } = {}): Promise<DossierSummary[]> {
    const kind = opts.kind ?? 'proposal';
    const ds = (await db.listDossiers(s.tenantId)).filter((d) => (kind === 'all' || (d.kind ?? 'proposal') === kind) && (!s.team || !d.authorId || inTeam(s, d.authorId)));
    const ids = ds.map((d) => d.id);
    const [its, links, names] = await Promise.all([
      ids.length ? db.listItems(ids) : Promise.resolve([]),
      ids.length ? db.listLinks(ids) : Promise.resolve([]),
      db.userNames([...new Set(ds.map((d) => d.authorId).filter((x): x is string => !!x))]),
    ]);
    const t = now().getTime();
    return ds
      .map((d) => ({
        ...d,
        authorName: d.authorId ? names.get(d.authorId) ?? null : null,
        itemCount: its.filter((i) => i.dossierId === d.id && i.visible).length,
        activeLinks: links.filter((l) => l.dossierId === d.id && l.isActive && (!l.expiresAt || new Date(l.expiresAt).getTime() > t)).length,
      }))
      // Orden determinista: sin empates (el id desempata).
      .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') || a.id.localeCompare(b.id));
  }

  async function createDossier(input: CreateDossierInput): Promise<string> {
    const tpl = input.fromDossierId ? await load(input.fromDossierId) : null;
    const account = isPartner ? s.partner?.accounts.find((a) => a.id === input.partnerAccountId) ?? null : null;
    if (isPartner && !account) throw new AdminError(422, 'Elige para qué cuenta es la propuesta');
    if (!isPartner && input.partnerAccountId) throw new AdminError(422, 'Solo los colaboradores crean propuestas de sus cuentas');
    if (isPartner && input.accountId) throw new AdminError(422, 'Los colaboradores venden en sus cuentas asignadas');
    if (account && tpl && tpl.partnerAccountId !== account.id) throw new AdminError(422, 'Solo puedes duplicar propuestas de la misma cuenta');
    const d = await db.insertDossier({
      tenantId: s.tenantId,
      authorId: s.userId,
      title: input.title,
      prospectName: input.prospectName ?? null,
      prospectCompany: input.prospectCompany ?? null,
      locale: tpl?.locale ?? opts.defaultLocale ?? 'es-ES',
      priceMode: tpl && !(pricesFromOptions && tpl.priceMode === 'total' && !tpl.priceOptionId) ? tpl.priceMode : 'none',
      totalPrice: tpl && !(pricesFromOptions && !tpl.priceOptionId) ? tpl.totalPrice : null,
      currency: tpl?.currency ?? 'EUR',
      partnerAccountId: account?.id ?? null,
      accountId: input.accountId ?? null,
      ...((input.kind ?? tpl?.kind) === 'deck' ? { kind: 'deck' as const } : {}),
    });
    // Un deck (docs/DECKS.md) nace con los bloques de inversión del espacio, en su orden.
    if (input.kind === 'deck' && !tpl) {
      const blocks = deckBlocks(latestByModule(await db.listCatalog(s.tenantId)));
      const pos = rebalance(blocks.length);
      for (const [k, b] of blocks.entries()) await db.insertItem({ dossierId: d.id, moduleVersionId: b.versionId, position: pos[k], visible: true, priceOverride: null, propOverrides: {} });
      return d.id;
    }
    const segmentId = account?.segmentId ?? tpl?.segmentId;
    if (segmentId) await db.updateDossier(d.id, { segmentId });
    if (tpl?.priceOptionId) await db.updateDossier(d.id, { priceOptionId: tpl.priceOptionId });
    if (tpl) {
      const src = await items(tpl.id);
      const pos = rebalance(src.length);
      for (const [k, i] of src.entries()) {
        await db.insertItem({
          dossierId: d.id, moduleVersionId: i.moduleVersionId, position: pos[k],
          visible: i.visible, priceOverride: pricesFromOptions ? null : i.priceOverride, propOverrides: i.propOverrides,
        });
      }
    }
    return d.id;
  }

  /**
   * Propuesta desde una empresa (docs/PROPOSAL_PRESETS.md §Desde la ficha): la crea ya con lo que su ficha sabe — su
   * sector (o el que encaja), la receta montada con las respuestas que la ficha contesta y el estilo de sus canciones.
   * Lo que falla al montar (receta incompleta) no impide crearla: se queda vacía para montarla a mano.
   */
  async function createFromAccount(input: CreateDossierInput & { accountId: string; facts: AccountFacts; segmentIds: string[] }): Promise<string> {
    const { facts, segmentIds, ...create } = input;
    const id = await createDossier(create);
    const recipes = await Promise.all(segmentIds.map(async (sid) => ({ id: sid, proposal: await db.segmentProposal(s.tenantId, sid) })));
    const segmentId = pickSegment(facts, recipes);
    if (!segmentId || !(await db.segmentExists(s.tenantId, segmentId))) return id;
    await assertWrote(await db.updateDossier(id, { segmentId }));
    const recipe = recipes.find((r) => r.id === segmentId)?.proposal ?? (await db.segmentProposal(s.tenantId, segmentId));
    if (!recipe) return id;
    const d = await load(id);
    await mountPreset(id, d, 'full', inheritedAnswers(recipe, facts)).catch((e) => { if (!(e instanceof AdminError)) throw e; });
    const style = inheritedStyle(recipe, facts);
    if (style) await assertWrote(await db.updateDossier(id, { clientMedia: { ...(d.clientMedia ?? {}), musicStyle: style } }));
    return id;
  }

  /**
   * Dar una copia a uno o varios comerciales (docs/I18N.md §Contenido): misma propuesta (módulos, textos, sector,
   * receta, fotos), con ellos como autores, en borrador y en el idioma que se elija. Con `translator`, los textos propios
   * de la propuesta (títulos, nombre del cliente, personalizaciones) se traducen; los de los módulos ya los traduce el
   * espacio. Solo admin o gerente.
   */
  async function copyTo(fromId: string, userIds: string[], o: { locale?: string; translator?: TextTranslator | null } = {}): Promise<string[]> {
    if (!can(s.role).editAllDossiers) throw new AdminError(403, 'Solo un/a admin o gerente');
    const src = await load(fromId);
    const members = await db.listMembers(s.tenantId);
    const to = [...new Set(userIds)].filter(Boolean);
    if (!to.length || to.some((u) => !members.some((m) => m.userId === u && m.role !== 'partner'))) throw new AdminError(422, 'Elige a quién se la das');
    const locale = o.locale ? dossierPatchSchema.shape.locale.unwrap().safeParse(o.locale).data ?? src.locale : src.locale;
    const srcItems = await items(fromId);
    let tr = new Map<string, string>();
    if (o.translator && locale.slice(0, 2) !== src.locale.slice(0, 2)) {
      const texts = [...new Set([src.title, src.prospectName, src.prospectCompany, ...srcItems.flatMap((i) => overrideTexts(i.propOverrides))].filter((x): x is string => !!x && isText(x)))];
      try { tr = await o.translator.translate(texts, locale); } catch (e) { console.warn('[copy-translate]', e instanceof Error ? e.message : e); throw new AdminError(503, 'La IA no ha respondido; prueba en un momento'); }
    }
    const T = (x: string | null) => (x ? tr.get(x) ?? x : x);
    const ids: string[] = [];
    for (const u of to) {
      const id = await createDossier({ title: T(src.title)!.slice(0, 140), prospectName: T(src.prospectName)?.slice(0, 120) ?? undefined, prospectCompany: T(src.prospectCompany)?.slice(0, 120) ?? undefined, fromDossierId: fromId });
      await db.updateDossier(id, { authorId: u, locale: locale as never, preset: src.preset, clientMedia: src.clientMedia, situation: src.situation, viewMode: src.viewMode });
      if (tr.size) for (const it of await items(id)) {
        const next = applyTranslations(it.propOverrides, tr);
        if (JSON.stringify(next) !== JSON.stringify(it.propOverrides)) await db.updateItem(it.id, { propOverrides: next });
      }
      ids.push(id);
    }
    return ids;
  }

  async function deleteDossier(id: string): Promise<void> {
    const d = await loadEditable(id);
    if (d.status === 'published') throw new AdminError(409, 'Despublica o archiva el dossier antes de borrarlo');
    await assertWrote(await db.deleteDossier(id));
  }

  /** Monta la propuesta con la receta del sector: rehace la lista de módulos (docs/PROPOSAL_PRESETS.md). */
  async function mountPreset(id: string, d: DossierRecord, mode: 'full' | 'visual', rawAnswers: string[]) {
    if (!d.segmentId) throw new AdminError(422, 'Elige primero el sector del cliente');
    const recipe = await db.segmentProposal(s.tenantId, d.segmentId);
    if (!recipe) throw new AdminError(422, 'Este sector no tiene propuesta preparada: añade los módulos a mano');
    const answers = effectiveAnswers(recipe, rawAnswers);
    const plan = planProposal(recipe, mode, answers);
    const latest = new Map([...latestByModule(await db.listCatalog(s.tenantId)).values()].map((v) => [v.moduleKey, v]));
    const missing = plan.filter((b) => !latest.has(b.module)).map((b) => b.module);
    if (missing.length) throw new AdminError(422, `Faltan módulos en el catálogo: ${[...new Set(missing)].join(', ')}`);
    // Se comprueba todo antes de tocar nada: si un bloque no es válido, la propuesta se queda como estaba.
    const defaults = new Map((await db.listModuleVersions(s.tenantId)).map((v) => [v.id, v.defaultProps]));
    for (const b of plan) {
      const v = latest.get(b.module)!;
      const r = resolveItem(toRenderItem({ id: 'check', dossierId: id, moduleVersionId: v.versionId, position: 0, visible: true, priceOverride: null, propOverrides: b.props, version: v.version, defaultProps: defaults.get(v.versionId) ?? {}, defaultPrice: v.defaultPrice, currency: v.currency, moduleId: v.moduleId, moduleKey: v.moduleKey, moduleName: v.moduleName, blockType: v.blockType }), toPublicDossier(d, []), null);
      if (!r.ok) throw new AdminError(422, `El bloque «${b.block}» no es válido`, [r.reason]);
    }
    for (const it of await items(id)) await db.deleteItem(it.id);
    const pos = rebalance(plan.length);
    for (const [k, b] of plan.entries()) {
      await db.insertItem({ dossierId: id, moduleVersionId: latest.get(b.module)!.versionId, position: pos[k], visible: true, priceOverride: null, propOverrides: b.props });
    }
    await assertWrote(await db.updateDossier(id, { preset: { mode: mode, answers } }));
  }

  async function apply(id: string, input: BuilderOpInput): Promise<BuilderState> {
    const parsed = builderOpSchema.safeParse(input);
    if (!parsed.success) throw new AdminError(422, 'Datos no válidos', parsed.error.issues.map((i) => `${i.path.join('.') || 'op'}: ${i.message}`));
    const op = parsed.data;
    const d = await loadEditable(id);

    if (isPartner && (op.op === 'setPrice' || op.op === 'setPriceOption' || (op.op === 'update' && ['priceMode', 'totalPrice', 'currency'].some((k) => k in op.patch)))) {
      throw new AdminError(403, PRICES_LOCKED);
    }
    if (pricesFromOptions && (op.op === 'setPrice' || (op.op === 'update' && ('totalPrice' in op.patch || 'currency' in op.patch || op.patch.priceMode === 'total')))) {
      throw new AdminError(403, PRICE_FROM_OPTIONS);
    }

    switch (op.op) {
      case 'update': {
        // Un precio a medida (admin) deja de ser la tarifa.
        const custom = 'totalPrice' in op.patch || 'priceMode' in op.patch;
        await assertWrote(await db.updateDossier(id, custom && d.priceOptionId ? { ...op.patch, priceOptionId: null } : op.patch));
        break;
      }
      case 'setPriceOption': {
        if (!op.priceOptionId) {
          await assertWrote(await db.updateDossier(id, { priceOptionId: null, priceMode: 'none', totalPrice: null }));
          break;
        }
        const o = (await db.listPriceOptions(s.tenantId)).find((x) => x.id === op.priceOptionId && x.active);
        if (!o) throw new AdminError(404, 'Tarifa no disponible');
        if (o.quoteOnly) throw new AdminError(422, o.note ? `Tarifa a medida: ${o.note}` : 'Esta tarifa es a medida: no se elige en una propuesta');
        await assertWrote(await db.updateDossier(id, { priceOptionId: o.id, priceMode: 'total', totalPrice: o.amount, currency: o.currency }));
        break;
      }
      case 'addItem': {
        const catalog = await db.listCatalog(s.tenantId);
        if (!catalog.some((v) => v.versionId === op.moduleVersionId)) throw new AdminError(422, 'Ese módulo no está publicado en el catálogo');
        await insertAt(id, op.moduleVersionId, op.index);
        break;
      }
      // Paquetes (docs/PAQUETES.md): una foto del catálogo en la diapositiva «Paquetes» (antes del precio). El precio sale
      // del catálogo por tamaño; otro precio, solo un admin (como el precio a medida).
      case 'setPackages': {
        if (isPartner) throw new AdminError(403, 'Sin permiso para esta operación');
        const cat = (db.listProducts ? await db.listProducts(s.tenantId) : []).filter((p) => p.active);
        const picks = cleanPicks(op.packages, cat);
        const list = await items(id);
        const cur = list.find((i) => i.blockType === 'packages-offer');
        if (!picks.length) { if (cur) await assertWrote(await db.deleteItem(cur.id)); break; }
        const listTotal = listPrice(picks, cat, op.tier);
        if (listTotal == null) throw new AdminError(422, 'Algún paquete no tiene precio para ese tamaño');
        if (op.priceMode === 'custom' && pricesFromOptions) throw new AdminError(403, 'El precio lo fija tu empresa: otro precio, solo un admin');
        if (op.priceMode === 'custom' && op.price == null) throw new AdminError(422, 'Pon el precio al mes');
        const first = cat.find((p) => picks.some((x) => x.key === p.key))!;
        const snap = {
          packages: picks.map((x) => { const p = cat.find((c) => c.key === x.key)!; return { key: p.key, name: p.name, summary: p.summary, includes: p.includes, price: x.free ? 0 : p.prices[op.tier], free: x.free, freeNote: x.free ? p.freeNote : null }; }),
          currency: first.currency, period: first.period, total: op.priceMode === 'custom' ? op.price : listTotal, listTotal, tier: op.tier,
        };
        let itemId = cur?.id;
        if (!itemId) {
          const v = (await db.listCatalog(s.tenantId)).filter((x) => x.blockType === 'packages-offer').sort((a, b) => b.version - a.version)[0];
          if (!v) throw new AdminError(422, 'Falta el módulo «Paquetes» en el catálogo');
          const at = list.findIndex((i) => i.blockType === 'pricing-card');
          itemId = await insertAt(id, v.versionId, at < 0 ? undefined : at);
        }
        await assertWrote(await db.updateItem(itemId, { propOverrides: { ...(cur?.propOverrides ?? {}), ...snap } }));
        break;
      }
      case 'move': {
        const list = await items(id);
        const from = list.findIndex((i) => i.id === op.itemId);
        if (from < 0) throw new AdminError(404, 'Módulo no encontrado en este dossier');
        const to = Math.min(op.toIndex, list.length - 1);
        if (from === to) break;
        const position = tryRank(() => rankForMove(list.map((i) => i.position), from, to));
        const others = list.filter((i) => i.id !== op.itemId).map((i) => i.position);
        if (mustRebalance(others, position)) {
          const order = list.filter((i) => i.id !== op.itemId);
          order.splice(to, 0, list[from]);
          const pos = rebalance(order.length);
          await db.updateItemPositions(order.map((it, k) => ({ id: it.id, position: pos[k] })));
        } else {
          await assertWrote(await db.updateItem(op.itemId, { position }));
        }
        break;
      }
      case 'setVisible': {
        itemOf(await items(id), op.itemId);
        await assertWrote(await db.updateItem(op.itemId, { visible: op.visible }));
        break;
      }
      case 'setPrice': {
        itemOf(await items(id), op.itemId);
        await assertWrote(await db.updateItem(op.itemId, { priceOverride: op.priceOverride }));
        break;
      }
      case 'setProps': {
        const it = itemOf(await items(id), op.itemId);
        // Los paquetes y sus precios solo los pone setPackages (del catálogo): aquí se cambian los textos.
        if (it.blockType === 'packages-offer') {
          for (const k of PACKAGE_SNAP_KEYS) { if (k in it.propOverrides) op.propOverrides[k] = it.propOverrides[k]; else delete op.propOverrides[k]; }
        }
        if (JSON.stringify(op.propOverrides).length > MAX_OVERRIDES_BYTES) throw new AdminError(422, 'Personalización demasiado grande');
        const r = resolveItem(toRenderItem({ ...it, propOverrides: op.propOverrides }), toPublicDossier(d, []), null);
        if (!r.ok) throw new AdminError(422, 'Contenido inválido para este módulo', [r.reason]);
        await assertWrote(await db.updateItem(op.itemId, { propOverrides: op.propOverrides }));
        break;
      }
      case 'removeItem': {
        itemOf(await items(id), op.itemId);
        await assertWrote(await db.deleteItem(op.itemId));
        break;
      }
      case 'upgradeItem': {
        const it = itemOf(await items(id), op.itemId);
        const latest = latestByModule(await db.listCatalog(s.tenantId)).get(it.moduleId);
        if (!latest || latest.version <= it.version) throw new AdminError(409, 'Ya está en la última versión');
        await assertWrote(await db.updateItem(op.itemId, { moduleVersionId: latest.versionId }));
        break;
      }
      case 'setStatus': {
        if (op.status === d.status) break;
        if (op.status === 'published') {
          const st = await getState(id);
          if (st.publishBlockers.length) throw new AdminError(409, 'No se puede publicar todavía', st.publishBlockers);
        }
        await assertWrote(await db.updateDossier(id, {
          status: op.status,
          ...(op.status === 'published' ? { publishedAt: now().toISOString() } : {}),
        }));
        break;
      }
      case 'createLink': {
        const exp = op.expiresAt ?? null;
        if (exp && new Date(exp).getTime() <= now().getTime()) throw new AdminError(422, 'La caducidad debe ser futura');
        await db.insertLink(id, exp);
        break;
      }
      case 'setOutcome': {
        // Un deck no se «gana» como una venta (ganarlo convertiría al inversor en cliente).
        if (d.kind === 'deck' && op.outcome !== 'open') throw new AdminError(422, 'Un deck no tiene resultado de venta');
        await assertWrote(await db.updateDossier(id, {
          outcome: op.outcome, outcomeNote: op.note ?? null, outcomeAt: op.outcome === 'open' ? null : now().toISOString(),
        }));
        break;
      }
      case 'setSegment': {
        if (op.segmentId && !(await db.segmentExists(s.tenantId, op.segmentId))) throw new AdminError(404, 'Sector no encontrado');
        await assertWrote(await db.updateDossier(id, { segmentId: op.segmentId }));
        // Propuesta vacía y sector con receta: se monta sola (lo rápido). Si ya tiene módulos, no se toca nada.
        if (op.segmentId && (await items(id)).length === 0 && (await db.segmentProposal(s.tenantId, op.segmentId))) {
          await mountPreset(id, { ...d, segmentId: op.segmentId }, 'full', []).catch((e) => { if (!(e instanceof AdminError)) throw e; });
        }
        break;
      }
      case 'applyPreset': {
        await mountPreset(id, d, op.mode, op.answers);
        break;
      }
      case 'saveTemplate': {
        if (!d.segmentId || !d.preset?.mode) throw new AdminError(422, 'Monta antes la propuesta con la receta del sector');
        if ((await db.listProposalTemplates(s.tenantId, d.segmentId)).some((x) => x.name.toLowerCase() === op.name.toLowerCase())) throw new AdminError(409, 'Ya hay una combinación con ese nombre');
        await db.insertProposalTemplate(s.tenantId, { segmentId: d.segmentId, name: op.name, mode: d.preset.mode, answers: d.preset.answers ?? [], priceOptionId: d.priceOptionId ?? null, createdBy: s.userId });
        break;
      }
      case 'applyTemplate': {
        if (!d.segmentId) throw new AdminError(422, 'Elige primero el sector del cliente');
        const tpl = (await db.listProposalTemplates(s.tenantId, d.segmentId)).find((x) => x.id === op.templateId);
        if (!tpl) throw new AdminError(404, 'Combinación no encontrada');
        await mountPreset(id, d, tpl.mode, tpl.answers);
        if (tpl.priceOptionId && !isPartner) {
          const o = (await db.listPriceOptions(s.tenantId)).find((x) => x.id === tpl.priceOptionId && x.active && !x.quoteOnly);
          if (o) await assertWrote(await db.updateDossier(id, { priceOptionId: o.id, priceMode: 'total', totalPrice: o.amount, currency: o.currency }));
        }
        break;
      }
      case 'deleteTemplate': {
        if (!d.segmentId) throw new AdminError(404, 'Combinación no encontrada');
        const tpl = (await db.listProposalTemplates(s.tenantId, d.segmentId)).find((x) => x.id === op.templateId);
        if (!tpl) throw new AdminError(404, 'Combinación no encontrada');
        if (tpl.createdBy !== s.userId && s.role !== 'admin') throw new AdminError(403, 'Solo quien la guardó (o un admin) la borra');
        if (!(await db.deleteProposalTemplate(tpl.id))) throw new AdminError(403, 'Sin permiso para borrarla');
        break;
      }
      case 'setNextStep': {
        if (op.at && !op.text) throw new AdminError(422, 'Describe el próximo paso (p. ej. «Llamar para cerrar fecha»)');
        await assertWrote(await db.updateDossier(id, { nextStep: op.text ?? null, nextStepAt: op.at }));
        break;
      }
      case 'addContact': {
        const c = op.contact;
        if (c.personaId && !(await db.personaExists(s.tenantId, c.personaId))) throw new AdminError(404, 'Actor no encontrado');
        const existing = await db.listContacts([id]);
        if (existing.length >= 30) throw new AdminError(422, 'Máximo 30 contactos por cuenta');
        await db.insertContact(id, { ...c, position: Math.max(0, ...existing.map((x) => x.position)) + 1024 });
        break;
      }
      case 'updateContact': {
        if (!(await db.listContacts([id])).some((x) => x.id === op.contactId)) throw new AdminError(404, 'Contacto no encontrado');
        if (op.contact.personaId && !(await db.personaExists(s.tenantId, op.contact.personaId))) throw new AdminError(404, 'Actor no encontrado');
        await assertWrote(await db.updateContact(op.contactId, op.contact));
        break;
      }
      case 'removeContact': {
        if (!(await db.listContacts([id])).some((x) => x.id === op.contactId)) throw new AdminError(404, 'Contacto no encontrado');
        await assertWrote(await db.deleteContact(op.contactId));
        break;
      }
      case 'setAccount': {
        if (isPartner) throw new AdminError(422, 'Los colaboradores venden en sus cuentas asignadas');
        try { await assertWrote(await db.updateDossier(id, { accountId: op.accountId })); } catch (e) {
          if (e instanceof AdminError) throw e;
          if (/foreign key|violates/i.test(String(e))) throw new AdminError(404, 'Cuenta no encontrada');
          throw e;
        }
        break;
      }
      case 'setCoupon': {
        if (isPartner) throw new AdminError(403, 'Los cupones los aplica el equipo interno');
        try { await assertWrote(await db.updateDossier(id, { couponId: op.couponId })); } catch (e) {
          if (e instanceof AdminError) throw e;
          const m = String(e);
          if (/caducado|usos|no disponible/i.test(m)) throw new AdminError(409, m.match(/El cupón[^.(]*|Cupón no disponible/)?.[0]?.trim() ?? 'Cupón no disponible');
          if (/foreign key/i.test(m)) throw new AdminError(404, 'Cupón no encontrado');
          throw e;
        }
        break;
      }
      case 'setSituation': {
        // Se guardan solo las facetas con valor (las vacías = «no lo sé»).
        const clean = Object.fromEntries(Object.entries(op.situation).filter(([, v]) => v.length));
        await assertWrote(await db.updateDossier(id, { situation: clean }));
        break;
      }
      case 'revokeLink': {
        const links = await db.listLinks([id]);
        if (!links.some((l) => l.id === op.linkId)) throw new AdminError(404, 'Enlace no encontrado');
        await assertWrote(await db.revokeLink(op.linkId));
        break;
      }
    }
    return getState(id);
  }

  async function previewDossier(id: string): Promise<PublicDossier> {
    const d = await load(id);
    const [list, options] = await Promise.all([items(id), d.priceOptionId ? db.listPriceOptions(s.tenantId).catch(() => []) : Promise.resolve([])]);
    const chosen = options.find((o) => o.id === d.priceOptionId && o.active);
    // Igual que la pública: con la tarifa activa y precio a la vista, botón «Pagar».
    const payUrl = chosen?.paymentLink && d.priceMode !== 'none' ? paymentUrl(chosen.paymentLink, { dossierId: d.id, couponCode: d.discount?.code ?? null }) : null;
    return { ...toPublicDossier(d, list), payUrl, pricePeriod: chosen?.period ?? null };
  }

  /** Lo que se vende: la última versión publicada de cada módulo (al colaborador, solo los suyos y sin tarifa). */
  async function catalog(opts: { kind?: 'proposal' | 'deck' } = {}): Promise<CatalogVersion[]> {
    return [...latestByModule((await db.listCatalog(s.tenantId)).filter((c) => fitsKind(c.blockType, opts.kind))).values()].sort((a, b) => a.moduleName.localeCompare(b.moduleName, 'es'));
  }

  const media = createMediaService(db, s, opts.assets, canEdit);
  /**
   * Traspaso (docs/ORG.md §Traspasar): las propuestas abiertas de alguien (también de quien ya no está en el equipo) pasan
   * a otra persona. Solo admin. Las cerradas (ganadas o perdidas) se quedan con quien las hizo: cuentan en sus comisiones.
   */
  async function handOverDossiers(from: string, moves: Array<{ id: string; to: string }>): Promise<number> {
    if (!can(s.role).manageTenant) throw new AdminError(403, 'Solo un admin traspasa propuestas');
    const team = new Set((await db.listMembers(s.tenantId)).filter((m) => m.role !== 'partner').map((m) => m.userId));
    const theirs = new Set((await db.listDossiers(s.tenantId)).filter((d) => d.authorId === from && d.outcome === 'open' && d.status !== 'archived').map((d) => d.id));
    let n = 0;
    for (const m of moves) {
      if (m.to === from || !theirs.has(m.id)) continue;
      if (!team.has(m.to)) throw new AdminError(404, 'Esa persona no está en el equipo');
      if (await db.updateDossier(m.id, { authorId: m.to })) n++;
    }
    return n;
  }

  /**
   * Varias a la vez desde la lista (criterio de Cristian: «seleccionar todos para cambiar responsable… y archivar u
   * otras medidas»). Cada una con sus permisos de siempre; las que no se pueden se saltan y se cuentan:
   *  · assign: cambiar el responsable (solo admin, como el traspaso). Las cerradas (ganadas o perdidas) se quedan con
   *    quien las hizo: cuentan en sus comisiones.
   *  · archive / unarchive (vuelve a borrador) / delete (solo borradores y archivadas).
   */
  async function bulkDossiers(ids: string[], action: 'assign' | 'archive' | 'unarchive' | 'delete', to?: string): Promise<{ done: number; skipped: number }> {
    const uniq = [...new Set(ids.map(String))].slice(0, 500);
    if (!uniq.length) throw new AdminError(422, 'Elige al menos una propuesta');
    if (action === 'assign') {
      if (!can(s.role).manageTenant) throw new AdminError(403, 'Solo un admin cambia el responsable');
      const team = new Set((await db.listMembers(s.tenantId)).filter((m) => m.role !== 'partner').map((m) => m.userId));
      if (!to || !team.has(to)) throw new AdminError(404, 'Esa persona no está en el equipo');
    }
    let done = 0;
    let skipped = 0;
    for (const id of uniq) {
      const d = await db.getDossier(id);
      if (!d || d.tenantId !== s.tenantId) { skipped++; continue; }
      const ok = action === 'assign' ? d.outcome === 'open' && d.authorId !== to
        : !canEdit(d) ? false
        : action === 'archive' ? d.status !== 'archived'
        : action === 'unarchive' ? d.status === 'archived'
        : d.status !== 'published';
      if (!ok) { skipped++; continue; }
      const wrote = action === 'assign' ? await db.updateDossier(id, { authorId: to! })
        : action === 'archive' ? await db.updateDossier(id, { status: 'archived' })
        : action === 'unarchive' ? await db.updateDossier(id, { status: 'draft' })
        : await db.deleteDossier(id);
      if (wrote) done++; else skipped++;
    }
    return { done, skipped };
  }

  /** Nombres de personas (también de quien ya no está en el equipo), para el traspaso. Solo admin. */
  async function userNames(ids: string[]): Promise<Map<string, string>> {
    if (!can(s.role).manageTenant) throw new AdminError(403, 'Solo un admin');
    return ids.length ? db.userNames([...new Set(ids)]) : new Map();
  }

  return { getState, listDossiers, handOverDossiers, bulkDossiers, userNames, createDossier, createFromAccount, copyTo, deleteDossier, apply, previewDossier, canEdit, catalog, media };
}

export type AdminService = ReturnType<typeof createAdminService>;
