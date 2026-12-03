/**
 * Navegación de la consola: dos mundos y un conmutador (guía de consolas §7).
 *  - Vender: lo que hace cualquier vendedor cada día.
 *  - Configurar: lo que prepara el CEO o líder (solo admins).
 * Ningún item aparece o desaparece por permisos dentro de un mismo menú: cambia el mundo entero.
 */
import type { Role } from '../admin/types';
import type { IconName } from './icons';
import { can } from '../admin/permissions';
import { shellMessages } from '../i18n/messages/shell';

export interface NavItem { href: string; label: string; icon: IconName; on: boolean; count?: number; testid?: string }
export type NavMode = 'sell' | 'setup';

/**
 * Menú corto (5 + 5, docs/CRM_DINAMICO.md §8): cada destino agrupa páginas afines, que se recorren con las pestañas de
 * sección (sectionTabs) arriba de la página. Ninguna página ni dirección desaparece: solo cambia desde dónde se llega.
 */
interface Group { href: string; label: string; icon: IconName; testid?: string; count?: number; tabs: Array<{ href: string; label: string; testid?: string; exact?: boolean; show?: boolean }> }

function groups(role: Role, counts: { pendingPlaybook?: number; superadmin?: boolean; decks?: boolean }, L: typeof shellMessages.es.nav): { sell: Group[]; setup: Group[] } {
  const perms = can(role);
  const partner = role === 'partner';
  const sell: Group[] = [
    // Superadmin (docs/ORG.md): la plataforma se sirve en el acceso general; aquí, solo el botón del menú de la cuenta.
    partner
      ? { href: '/admin/start', label: L.start, icon: 'compass' as IconName, testid: 'nav-start', tabs: [{ href: '/admin/start', label: L.start }, { href: '/admin/compose', label: L.compose }] }
      : { href: '/admin/inicio', label: L.home, icon: 'gauge' as IconName, testid: 'nav-home', tabs: [
        { href: '/admin/inicio', label: L.home }, { href: '/admin/start', label: L.start, testid: 'tab-start' }, { href: '/admin/compose', label: L.compose, testid: 'tab-compose' },
      ] },
    // CRM = empresas, su tablero (§34) y personas; antes que Propuestas: la propuesta es el último paso de la venta.
    // Meter y arreglar datos (criterio de Cristian, 3-dic-2026: «Datos del CRM» mezclaba importar con configurar), aquí
    // y solo para admins: se hace mientras se trabaja el CRM y el resultado se ve en él. Cómo es el CRM, en Configurar.
    ...(perms.useAccounts ? [{ href: '/admin/accounts', label: L.accounts, icon: 'map-pin' as IconName, testid: 'nav-accounts', tabs: [
      { href: '/admin/accounts', label: L.companies, testid: 'tab-companies' }, { href: '/admin/accounts/tablero', label: L.board, testid: 'tab-board' },
      { href: '/admin/people', label: L.people, testid: 'tab-people' },
      { href: '/admin/leads', label: L.leads, testid: 'tab-leads', show: perms.manageAccounts },
      { href: '/admin/accounts/correos', label: L.emails, testid: 'tab-emails', show: !partner },
      { href: '/admin/arranca', label: L.dataIn, testid: 'tab-data-in', show: perms.importCrm },
      { href: '/admin/import', label: '', show: false },
      { href: '/admin/limpiar', label: L.dataFix, testid: 'tab-data-fix', show: perms.importCrm },
      { href: '/admin/ciudades', label: '', show: false },
    ] }] : []),
    // Clientes (docs/CLIENTS.md): los ya cerrados, para cuidarlos (acuerdo, contacto periódico).
    ...(perms.useAccounts ? [{ href: '/admin/clientes', label: L.clients, icon: 'handshake' as IconName, testid: 'nav-clients', tabs: [] }] : []),
    { href: '/admin', label: partner ? L.myAccounts : L.dossiers, icon: (partner ? 'store' : 'file-text') as IconName, testid: 'nav-dossiers', tabs: [
      { href: '/admin', label: partner ? L.myAccounts : L.dossiers, exact: true }, { href: '/admin/dossiers', label: '', show: false }, { href: '/admin/analytics', label: L.analytics, testid: 'tab-analytics' },
    ] },
    // Decks de inversión (docs/DECKS.md): solo en los espacios donde el superadmin la ha activado (startups).
    ...(counts.decks && !partner ? [{ href: '/admin/decks', label: L.decks, icon: 'presentation' as IconName, testid: 'nav-decks', tabs: [
      { href: '/admin/decks', label: L.decks, exact: true }, { href: '/admin/decks/analitica', label: L.analytics, testid: 'tab-decks-analytics' },
    ] }] : []),
    { href: '/admin/learn', label: L.learn, icon: 'graduation-cap', testid: 'nav-learn', tabs: [{ href: '/admin/learn', label: L.learn }, { href: '/admin/wins', label: L.wins, testid: 'tab-wins' }] },
    { href: '/admin/commissions', label: L.myCommissions, icon: 'wallet', testid: 'nav-my-commissions', tabs: [{ href: '/admin/commissions', label: L.myCommissions, exact: true }] },
  ];
  const setup: Group[] = [
    { href: '/admin/setup', label: L.company, icon: 'building2', testid: 'nav-company', tabs: [
      { href: '/admin/setup', label: L.setup }, { href: '/admin/brand', label: L.brand, show: perms.manageTenant },
    ] },
    // Leads entrantes (docs/PLAN_AJUSTES.md): los pasos para que la web o la app manden leads y se les conteste. La
    // bandeja sigue en Vender → CRM; aquí solo se configura.
    ...(perms.manageTenant ? [{ href: '/admin/leads/configurar', label: L.leadsIn, icon: 'inbox' as IconName, testid: 'nav-leads-in', tabs: [
      { href: '/admin/leads/configurar', label: L.leadsSteps, testid: 'tab-leads-steps' }, { href: '/admin/leads/ajustes', label: L.leadsAll, testid: 'tab-leads-settings' },
      { href: '/admin/leads/privacidad', label: L.leadsRights, testid: 'tab-leads-rights' },
    ] }] : []),
    // Asistente de WhatsApp (docs/PLAN_AJUSTES.md, paso 5): a qué número escribe el equipo y quién tiene el teléfono puesto.
    ...(perms.manageTenant ? [{ href: '/admin/asistente', label: L.assistant, icon: 'whatsapp' as IconName, testid: 'nav-assistant', tabs: [] }] : []),
    { href: '/admin/playbook', label: L.playbook, icon: 'book-open', count: counts.pendingPlaybook || undefined, tabs: [] },
    ...(perms.manageTenant ? [{ href: '/admin/catalog', label: L.catalogPrices, icon: 'boxes' as IconName, testid: 'nav-catalog', tabs: [
      { href: '/admin/catalog', label: L.catalog }, { href: '/admin/prices', label: L.prices, testid: 'tab-prices' },
    ] }] : []),
    { href: '/admin/team', label: L.team, icon: 'users', testid: 'nav-team', tabs: [
      { href: '/admin/team', label: L.team, exact: true }, { href: '/admin/team/partners', label: '', show: false },
      { href: '/admin/team/org', label: L.org, testid: 'tab-org' },
      { href: '/admin/territory', label: L.territory, show: perms.manageAccounts, testid: 'tab-territory' },
    ] },
    // Tu CRM (solo admin): cómo es el CRM. Tipos de cliente, su cualificación, los campos de las fichas y qué mira la IA.
    ...(perms.manageTenant ? [{ href: '/admin/team/fields', label: L.crmSetup, icon: 'layers' as IconName, testid: 'nav-crm-setup', tabs: [] }] : []),
    { href: '/admin/commissions/team', label: L.commissions, icon: 'wallet', tabs: [] },
  ];
  return { sell, setup };
}

const under = (path: string, p: string, exact?: boolean) => path === p || (!exact && path.startsWith(`${p}/`));
/** El grupo de una ruta: el de la pestaña más específica que la contiene. */
function groupOf(gs: Group[], path: string): Group | null {
  let best: { g: Group; len: number } | null = null;
  for (const g of gs) {
    for (const t of g.tabs.length ? g.tabs : [{ href: g.href, exact: false }]) {
      const hit = t.href === '/admin' ? path === '/admin' : under(path, t.href, t.exact);
      if (hit && (!best || t.href.length > best.len)) best = { g, len: t.href.length };
    }
  }
  return best?.g ?? null;
}

export function navFor(role: Role, path: string, counts: { pendingPlaybook?: number; superadmin?: boolean; decks?: boolean } = {}, L = shellMessages.es.nav) {
  const perms = can(role);
  const { sell, setup } = groups(role, counts, L);
  const inSetup = perms.configure && !!groupOf(setup, path);
  const mode: NavMode = inSetup ? 'setup' : 'sell';
  const list = mode === 'setup' ? setup : sell;
  const current = groupOf(list, path);
  // Las analíticas de una propuesta cuelgan de Propuestas.
  const items: NavItem[] = list.map((g) => ({ href: g.href, label: g.label, icon: g.icon, testid: g.testid, count: g.count, on: current === g || (g.href === '/admin' && /^\/admin\/dossiers\//.test(path)) }));
  return {
    mode,
    canSwitch: perms.configure,
    modes: [
      { key: 'sell' as const, label: L.sell, href: '/admin', icon: 'target' as IconName },
      { key: 'setup' as const, label: L.configure, href: '/admin/setup', icon: 'settings' as IconName },
    ],
    items,
  };
}

/** Pestañas de la sección actual (si tiene más de una visible). Las pinta el layout arriba de la página. */
export function sectionTabs(role: Role, path: string, counts: { superadmin?: boolean; decks?: boolean } = {}, L = shellMessages.es.nav) {
  const { sell, setup } = groups(role, counts, L);
  const perms = can(role);
  const g = (perms.configure ? groupOf(setup, path) : null) ?? groupOf(sell, path);
  // Las pantallas de detalle (una propuesta, un colaborador…) no llevan pestañas de sección.
  if (!g || /^\/admin\/dossiers\//.test(path) || /^\/admin\/team\/partners\//.test(path)) return [];
  const tabs = g.tabs.filter((t) => t.show !== false && t.label);
  if (tabs.length < 2) return [];
  // Pestañas que agrupan otras páginas: «Meter datos» (importar) y «Arreglar datos» (ordenar ciudades).
  const ALSO: Record<string, string[]> = { '/admin/arranca': ['/admin/import'], '/admin/limpiar': ['/admin/ciudades'] };
  const hit = (t: (typeof tabs)[number]) => (t.href === '/admin' ? path === '/admin' : under(path, t.href, t.exact) || (t.href === '/admin/learn' && path.startsWith('/admin/learn'))
    || (ALSO[t.href] ?? []).some((p) => under(path, p)));
  // Si dos pestañas contienen la ruta, se marca la más concreta.
  const best = tabs.filter(hit).sort((a, b) => b.href.length - a.href.length)[0];
  return tabs.map((t) => ({ href: t.href, label: t.label, testid: t.testid, on: t === best }));
}
