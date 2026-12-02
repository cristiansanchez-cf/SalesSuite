/**
 * Descargar el aprendizaje (docs/APRENDIZAJE.md): solo el superadmin, en el acceso general. Los mismos días y la misma
 * persona que se están viendo (?d=7&u=…), todos los espacios o uno (?t=), con la última revisión, en un .txt.
 */
import type { APIRoute } from 'astro';
import { learningStore } from '~/lib/learning/store';
import { exportText } from '~/lib/learning/review';

export const GET: APIRoute = async ({ locals, url }) => {
  const admin = locals.admin;
  if (!admin?.session.superadmin || !locals.hub) return new Response('No', { status: 403 });
  const store = learningStore();
  if (!store) return new Response('El aprendizaje no está listo', { status: 503 });
  const now = new Date();
  const days = Math.min(30, Math.max(1, Number(url.searchParams.get('d')) || 7));
  const from = new Date(now.getTime() - days * 86_400_000).toISOString();
  const [logs, [review]] = await Promise.all([store.list({ from, userId: url.searchParams.get('u') || undefined, tenantId: url.searchParams.get('t') || undefined, limit: 20000 }), store.reviews(1)]);
  const text = exportText({ logs, review: review ?? null, from, to: now.toISOString() });
  // El nombre del archivo dice de qué espacio es (si se ha pedido uno).
  const space = url.searchParams.get('t') ? (logs.find((x) => x.tenantName)?.tenantName ?? 'espacio') : 'todos';
  const slug = space.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'espacio';
  return new Response(text, { headers: {
    'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store',
    'content-disposition': `attachment; filename="aprendizaje-${slug}-${now.toISOString().slice(0, 10)}-${days}d.txt"`,
  } });
};
