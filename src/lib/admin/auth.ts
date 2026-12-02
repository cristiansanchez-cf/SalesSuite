/**
 * Sesión de la consola.
 * - Supabase: @supabase/ssr con cookies httpOnly; el cliente lleva el JWT del usuario → RLS.
 * - Demo (sin Supabase): cookie con el id de un usuario de DEMO_USERS. Solo existe en modo demo.
 */
import { createServerClient, parseCookieHeader } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AstroCookies } from 'astro';
import { appMode } from '../mode';
import { demoDb } from '../data/store';
import { env } from '../env';

/** Umbral de cierres para ordenar por datos: 20 en producción; 0 en demo (sus 4 cierres de ejemplo enseñan la función). */
function minClosesFor(): number {
  const v = Number(env('EVIDENCE_MIN_CLOSES'));
  return Number.isFinite(v) && env('EVIDENCE_MIN_CLOSES') ? v : appMode() === 'supabase' ? 20 : 0;
}
import type { TenantContext } from '../types';
import type { AdminDb } from './db';
import type { AssetStore, Identity } from './db';
import { demoAdminDb, demoAssets, demoIdentity } from './db-demo';
import { supabaseAdminDb, supabaseAssets, supabaseIdentity } from './db-supabase';
import { resendMailer } from '../notify/mailer';
import { createAdminService, type AdminService } from './service';
import { createTenantAdminService, type TenantAdminService } from './tenant-service';
import type { PlaybookDb } from '../playbook/db';
import { demoPlaybookDb } from '../playbook/db-demo';
import { supabasePlaybookDb } from '../playbook/db-supabase';
import { createPlaybookService, type PlaybookService } from '../playbook/service';
import type { AdminSession } from './types';
import { scopeAdminDb, scopeEvidenceDb, scopePlaybookDb } from '../partner/scope';
import type { EvidenceDb } from '../evidence/db';
import { demoEvidenceDb } from '../evidence/db-demo';
import { supabaseEvidenceDb } from '../evidence/db-supabase';
import { createEvidenceService, type EvidenceService } from '../evidence/service';
import type { AccountsDb } from '../accounts/db';
import { demoAccountsDb } from '../accounts/db-demo';
import { forgetting } from '../accounts/shared';
import { supabaseAccountsDb } from '../accounts/db-supabase';
import { memoReads, type ReadCache } from '../data/request-cache';
import { createAccountsService, emptyAccountsDb, type AccountsService } from '../accounts/service';
import { createCrmService, emptyCrmDb, type CrmService } from '../crm/service';
import type { CrmDb } from '../crm/db';
import { demoCrmDb } from '../crm/db-demo';
import { supabaseCrmDb } from '../crm/db-supabase';
import type { CommissionsDb } from '../commissions/db';
import { demoCommissionsDb } from '../commissions/db-demo';
import { supabaseCommissionsDb } from '../commissions/db-supabase';
import { createCommissionsService, emptyCommissionsDb, type CommissionsService } from '../commissions/service';
import type { NotifyDb } from '../notify/db';
import { demoNotifyDb } from '../notify/db-demo';
import { supabaseNotifyDb } from '../notify/db-supabase';
import { createNotifyService, emptyNotifyDb, type NotifyService } from '../notify/service';
import { createAnalyticsService, type AnalyticsService } from '../analytics/service';
import { emptyAnalyticsDb, type AnalyticsDb } from '../analytics/db';
import { demoAnalyticsDb } from '../analytics/db-demo';
import { supabaseAnalyticsDb } from '../analytics/db-supabase';
import type { OrgDb } from '../org/db';
import { demoOrgDb } from '../org/db-demo';
import { supabaseOrgDb } from '../org/db-supabase';
import { createOrgService, type OrgService } from '../org/service';
import { emptyOrgDb } from '../org/empty';
import { demoContentI18nDb, emptyContentI18nDb, supabaseContentI18nDb, type ContentI18nDb } from '../i18n/content-db';
import { translateAdminDb, translateEvidenceDb, translatePlaybookDb } from '../i18n/content-overlay';

export const DEMO_COOKIE = 'ss_demo_user';
/** Demo: espacio elegido en «Cambiar de espacio» (en producción el espacio lo decide el dominio). */
export const DEMO_TENANT_COOKIE = 'ss_demo_tenant';

export interface RequestLike {
  request: Request;
  cookies: AstroCookies;
  url: URL;
}

export interface AdminContext {
  mode: 'supabase' | 'demo';
  session: AdminSession;
  /** Idiomas a los que el espacio traduce su contenido, y sus traducciones (docs/I18N.md §Contenido). */
  content: ContentI18nDb;
  service: AdminService;
  /** Equipo, catálogo y marca (cada método exige rol admin). */
  tenantAdmin: TenantAdminService;
  /** Playbook de ventas (aprender, aportar; editar si admin). */
  playbook: PlaybookService;
  /** Qué ha funcionado: cierres documentados, situaciones y recomendaciones. */
  evidence: EvidenceService;
  /** Avisos de esta persona (campana, página y preferencia de email). */
  notifications: NotifyService;
  /** Cuentas del CRM y territorio (docs/ACCOUNTS.md). */
  accounts: AccountsService;
  crm: CrmService;
  /** Comisiones (docs/COMMISSIONS.md). */
  commissions: CommissionsService;
  /** Organigrama: delegaciones, gerentes y (superadmin) la plataforma (docs/ORG.md). */
  org: OrgService;
  /** Analítica de dossiers: aperturas, tiempo y secciones (docs/ANALYTICS.md). */
  analytics: AnalyticsService;
  /** Cliente Supabase con la sesión del usuario (solo modo supabase). */
  supabase: SupabaseClient | null;
}

export type AuthResult =
  | { kind: 'ok'; admin: AdminContext }
  | { kind: 'anonymous' }
  | { kind: 'forbidden'; email: string; reason?: 'partner-expired'; expiresAt?: string | null };

export const authMode = (): 'supabase' | 'demo' => (appMode() === 'supabase' ? 'supabase' : 'demo');

export const cookieBase = (url: URL) => ({ path: '/', httpOnly: true, sameSite: 'lax' as const, secure: url.protocol === 'https:' });

export function supabaseServerClient(ctx: RequestLike): SupabaseClient {
  return createServerClient(env('PUBLIC_SUPABASE_URL')!, env('PUBLIC_SUPABASE_ANON_KEY')!, {
    cookies: {
      getAll: () => parseCookieHeader(ctx.request.headers.get('cookie') ?? '').map((c) => ({ name: c.name, value: c.value ?? '' })),
      setAll: (list) => list.forEach(({ name, value, options }) => ctx.cookies.set(name, value, { ...options, ...cookieBase(ctx.url) })),
    },
  });
}

export interface Deps {
  identity: Identity | null; assets: AssetStore; supabase: SupabaseClient | null; playbookDb: PlaybookDb; evidenceDb: EvidenceDb;
  /** AdminDb para colaboradores (en Supabase: catálogo e items por RPC, sin tarifa). */
  partnerDb: () => AdminDb;
  /** Avisos (opcional: los contratos de otros módulos no los necesitan). */
  notifyDb?: NotifyDb;
  /** Cuentas (opcional, igual que los avisos). Recibe el usuario: en demo replica auth.uid(). */
  accountsDb?: (userId: string) => AccountsDb;
  crmDb?: (userId: string) => CrmDb;
  /** Comisiones (opcional). Recibe el usuario: en demo replica auth.uid(). */
  commissionsDb?: (userId: string) => CommissionsDb;
  /** Visitas a dossiers (opcional). */
  analyticsDb?: AnalyticsDb;
  /** Organigrama y superadmin (opcional). */
  orgDb?: OrgDb;
  /** Contenido traducido (opcional: sin él, todo en el idioma original). */
  contentDb?: ContentI18nDb;
  /**
   * Caché de lecturas de esta petición (request-cache.ts). Solo para un contexto que vive una petición (authenticate);
   * los tests de contrato reutilizan un contexto con varios usuarios escribiendo, y ahí no vale.
   */
  requestCache?: boolean;
}

/** Rol → contexto de consola. Exportado para los tests de contrato (mismo cableado que producción). */
export async function buildAdminContext(baseDb: AdminDb, user: { id: string; email: string; name: string | null }, tenant: TenantContext, mode: AdminContext['mode'], deps: Deps): Promise<AuthResult> {
  const org = deps.orgDb ?? emptyOrgDb;
  const [member, superadmin] = await Promise.all([baseDb.membershipRole(user.id, tenant.id), org.isSuperadmin(user.id).catch(() => false)]);
  // El superadmin entra en cualquier espacio como admin (aunque no sea miembro).
  const role = superadmin ? 'admin' : member;
  if (!role) return { kind: 'forbidden', email: user.email };
  const session: AdminSession = { userId: user.id, email: user.email, displayName: user.name, tenantId: tenant.id, role, superadmin };
  if (role === 'lead' || role === 'rep') {
    const byUser = await org.memberDelegations(tenant.id).catch(() => new Map<string, string>());
    session.delegationId = byUser.get(user.id) ?? null;
    // Gerente de delegación: ve a los suyos (y a sí mismo). El global (sin delegación) ve todo.
    if (role === 'lead' && session.delegationId) {
      session.team = [...byUser].filter(([, d]) => d === session.delegationId).map(([u]) => u).concat(user.id);
      session.delegationName = (await org.listDelegations(tenant.id).catch(() => [])).find((d) => d.id === session.delegationId)?.name ?? null;
    }
  }
  let db = baseDb;
  let playbookDb = deps.playbookDb;
  let evidenceDb = deps.evidenceDb;
  if (role === 'partner') {
    const profile = await baseDb.getPartnerProfile(tenant.id, user.id);
    if (!profile) return { kind: 'forbidden', email: user.email };
    if (profile.expiresAt && new Date(profile.expiresAt).getTime() <= Date.now()) {
      return { kind: 'forbidden', email: user.email, reason: 'partner-expired', expiresAt: profile.expiresAt };
    }
    const pdb = deps.partnerDb();
    const accounts = (await pdb.listPartnerAccounts(tenant.id, user.id)).sort((a, b) => a.position - b.position);
    const scoped = { ...session, partner: { ...profile, accounts } };
    session.partner = scoped.partner;
    db = scopeAdminDb(pdb, scoped);
    playbookDb = scopePlaybookDb(deps.playbookDb, scoped);
    evidenceDb = scopeEvidenceDb(deps.evidenceDb, scoped);
  }
  // Lo que se lee del contenido lleva su traducción encima cuando la petición tiene idioma de contenido (middleware).
  db = translateAdminDb(db);
  playbookDb = translatePlaybookDb(playbookDb);
  evidenceDb = translateEvidenceDb(evidenceDb);
  // Lecturas repetidas en la misma petición (zonas, miembros, la empresa…), una sola vez; cualquier escritura la vacía.
  const cache: ReadCache = new Map();
  const memo = deps.requestCache ? memoReads : <T extends object>(x: T) => x;
  db = memo(db, ['listMembers'], cache, 'admin');
  const accountsDb = memo(deps.accountsDb?.(user.id) ?? emptyAccountsDb,
    ['listZones', 'listAssignments', 'getRules', 'getKinds', 'listFields', 'getAccount', 'getPriorityWeights', 'getQualPack', 'listAccountIndex'], cache, 'acc');
  const crmDb = memo(deps.crmDb?.(user.id) ?? emptyCrmDb, ['listLinks'], cache, 'crm');
  const service = createAdminService(db, session, { defaultLocale: tenant.defaultLocale, assets: deps.assets });
  return {
    kind: 'ok',
    admin: {
      mode, session, supabase: deps.supabase, service, content: deps.contentDb ?? emptyContentI18nDb,
      tenantAdmin: createTenantAdminService(db, session, { identity: deps.identity, assets: deps.assets }),
      playbook: createPlaybookService(playbookDb, db, session, { admin: service, evidence: evidenceDb, minCloses: minClosesFor() }),
      evidence: createEvidenceService(evidenceDb, playbookDb, db, session, { admin: service, minCloses: minClosesFor() }),
      notifications: createNotifyService(deps.notifyDb ?? emptyNotifyDb, session),
      accounts: createAccountsService(accountsDb, db, session),
      crm: createCrmService(crmDb, accountsDb, db, session, { locale: tenant.defaultLocale }),
      commissions: createCommissionsService(deps.commissionsDb?.(user.id) ?? emptyCommissionsDb,
        { admin: db, accounts: accountsDb }, session),
      analytics: createAnalyticsService(deps.analyticsDb ?? emptyAnalyticsDb, service, session),
      org: createOrgService(org, db, session, { zones: async () => (await accountsDb.listZones(tenant.id)).map((z) => ({ id: z.id, name: z.name, parentId: z.parentId })), identity: deps.identity }),
    },
  };
}

/** Service role SOLO para invitar usuarios. Si falta, invitar devuelve un 503 explicativo. */
/** Último código pedido por email (un envío cada 45 s por servidor; ver login.astro). */
export const codeSentAt: Map<string, number> = ((globalThis as { __codeSentAt?: Map<string, number> }).__codeSentAt ??= new Map());

export function serviceIdentity(): Identity | null {
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  const mail = env('RESEND_API_KEY') && env('RESEND_FROM') ? resendMailer(env('RESEND_API_KEY')!, env('RESEND_FROM')!) : null;
  return key ? supabaseIdentity(env('PUBLIC_SUPABASE_URL')!, key, mail) : null;
}

/**
 * Apunta que la persona ha entrado en este espacio (Equipo enseña quién no ha entrado aún, para reenviarle la invitación).
 * Una vez por hora como mucho: una cookie evita llamar a la base de datos en cada petición.
 */
async function touchSeen(ctx: RequestLike, db: AdminDb, r: AuthResult, tenantId: string): Promise<AuthResult> {
  if (r.kind !== 'ok' || !db.touchMembership) return r;
  const name = `co_seen_${tenantId.slice(0, 8)}`;
  if (ctx.cookies.get(name)?.value) return r;
  await db.touchMembership(tenantId, r.admin.session.userId).catch(() => {});
  try { ctx.cookies.set(name, '1', { ...cookieBase(ctx.url), maxAge: 3600 }); } catch { /* respuesta ya enviada */ }
  return r;
}

export async function authenticate(ctx: RequestLike, tenant: TenantContext): Promise<AuthResult> {
  if (authMode() === 'demo') {
    const u = demoDb().users.find((x) => x.id === ctx.cookies.get(DEMO_COOKIE)?.value);
    if (!u) return { kind: 'anonymous' };
    const ddb = demoAdminDb();
    return touchSeen(ctx, ddb, await buildAdminContext(ddb, { id: u.id, email: u.email, name: u.display_name || null }, tenant, 'demo',
      { identity: demoIdentity(), assets: demoAssets, supabase: null, playbookDb: demoPlaybookDb(), evidenceDb: demoEvidenceDb(), partnerDb: () => demoAdminDb(), notifyDb: demoNotifyDb(), accountsDb: demoAccountsDb, crmDb: (a: string) => forgetting(demoCrmDb(a)), commissionsDb: demoCommissionsDb, analyticsDb: demoAnalyticsDb(), orgDb: demoOrgDb(), contentDb: demoContentI18nDb(), requestCache: true }), tenant.id);
  }
  const sb = supabaseServerClient(ctx);
  // getUser() valida el JWT contra Supabase Auth (getSession() solo lee la cookie).
  const { data, error } = await sb.auth.getUser();
  if (error || !data.user) return { kind: 'anonymous' };
  const sdb = supabaseAdminDb(sb);
  return touchSeen(ctx, sdb, await buildAdminContext(sdb, { id: data.user.id, email: data.user.email ?? '', name: (data.user.user_metadata?.name as string) ?? null }, tenant, 'supabase', supabaseDeps(sb)), tenant.id);
}

/** El cableado de Supabase con el cliente de una sesión (la RLS es la de esa persona). */
function supabaseDeps(sb: SupabaseClient): Deps {
  return { identity: serviceIdentity(), assets: supabaseAssets(sb), supabase: sb, playbookDb: supabasePlaybookDb(sb), evidenceDb: supabaseEvidenceDb(sb), partnerDb: () => supabaseAdminDb(sb, { partner: true }), notifyDb: supabaseNotifyDb(sb), accountsDb: () => supabaseAccountsDb(sb), crmDb: () => forgetting(supabaseCrmDb(sb)), commissionsDb: () => supabaseCommissionsDb(sb), analyticsDb: supabaseAnalyticsDb(sb), orgDb: supabaseOrgDb(sb), contentDb: supabaseContentI18nDb(sb), requestCache: true };
}

/**
 * El contexto de una persona para un trabajo del servidor hecho en su nombre (correos al CRM, docs/CRM_DINAMICO.md §47):
 * con SUS permisos (una sesión suya de un solo uso), nunca con los de la plataforma. null si ya no es del espacio.
 */
export async function contextAs(tenant: TenantContext, userId: string): Promise<AdminContext | null> {
  if (authMode() === 'demo') {
    const u = demoDb().users.find((x) => x.id === userId);
    if (!u) return null;
    const r = await buildAdminContext(demoAdminDb(), { id: u.id, email: u.email, name: u.display_name || null }, tenant, 'demo',
      { identity: demoIdentity(), assets: demoAssets, supabase: null, playbookDb: demoPlaybookDb(), evidenceDb: demoEvidenceDb(), partnerDb: () => demoAdminDb(), notifyDb: demoNotifyDb(), accountsDb: demoAccountsDb, crmDb: (a: string) => forgetting(demoCrmDb(a)), commissionsDb: demoCommissionsDb, analyticsDb: demoAnalyticsDb(), orgDb: demoOrgDb(), contentDb: demoContentI18nDb() });
    return r.kind === 'ok' ? r.admin : null;
  }
  const url = env('PUBLIC_SUPABASE_URL'), anon = env('PUBLIC_SUPABASE_ANON_KEY'), key = env('SUPABASE_SERVICE_ROLE_KEY');
  const identity = serviceIdentity();
  if (!url || !anon || !key || !identity?.oneTimeLogin) return null;
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: user } = await admin.from('users').select('email, display_name').eq('id', userId).maybeSingle();
  if (!user?.email) return null;
  const sb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await sb.auth.verifyOtp({ type: 'magiclink', token_hash: await identity.oneTimeLogin(user.email) });
  if (error || !data.user || data.user.id !== userId) return null;
  const r = await buildAdminContext(supabaseAdminDb(sb), { id: userId, email: user.email, name: user.display_name ?? null }, tenant, 'supabase', supabaseDeps(sb));
  return r.kind === 'ok' ? r.admin : null;
}

export function demoLogin(ctx: RequestLike, userId: string): boolean {
  if (authMode() !== 'demo' || !demoDb().users.some((u) => u.id === userId)) return false;
  ctx.cookies.set(DEMO_COOKIE, userId, { ...cookieBase(ctx.url), maxAge: 60 * 60 * 8 });
  return true;
}

export async function logout(ctx: RequestLike): Promise<void> {
  ctx.cookies.delete(DEMO_COOKIE, { path: '/' });
  if (authMode() === 'supabase') await supabaseServerClient(ctx).auth.signOut();
}

/** Solo rutas internas de la consola (evita open redirect). */
export function safeNext(raw: string | null | undefined): string {
  // Sin destino, o «/admin» a secas (la entrada típica: el dominio del espacio): a su pantalla de inicio (/admin/home).
  // En la consulta, también «+» y «~»: los usa el «Autorizar» de OAuth (scope=crm+offline_access, PKCE) al volver del login.
  return raw && raw !== '/admin' && /^\/admin(\/[\w\-/.]*)?(\?[\w\-=&%.+~]*)?$/.test(raw) && !raw.includes('//') ? raw : '/admin/home';
}
