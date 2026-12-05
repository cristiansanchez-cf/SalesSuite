import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LIVE_CAM_STEPS, liveCamParts } from './steps';
import { liveCamsSchema } from './schema';

describe('directo desde los móviles', () => {
  it('seis pasos en dos diapositivas: lo que hace el asistente y lo que pasa en la sala', () => {
    expect(LIVE_CAM_STEPS.map((s) => s.key)).toEqual(['invite', 'consent', 'line', 'desk', 'live', 'after']);
    expect(liveCamParts().map((p) => p.keys)).toEqual([['invite', 'consent', 'line'], ['desk', 'live', 'after']]);
  });
  it('de 1 a 4 cámaras a la vez; por defecto 3 y sin fotos (persona ilustrada)', () => {
    expect(liveCamsSchema.safeParse({ title: 'x', cams: 5 }).success).toBe(false);
    const p = liveCamsSchema.parse({ title: 'x' });
    expect(p.cams).toBe(3);
    expect(p.photos).toEqual([]);
    expect(p.badge).toBe('');
  });
  it('el copy no vende lo que no hay: sin sonido, no se graba, nada sale sin el operador; sin «beta» ni «ya lo tenemos»', () => {
    const all = LIVE_CAM_STEPS.map((s) => `${s.says} ${s.owner ?? ''}`).join(' ');
    expect(all).toMatch(/sin sonido/);
    expect(all).toMatch(/no se graba/);
    expect(all).toMatch(/Nada sale sin que el operador/);
    expect(all).not.toMatch(/beta|ya lo tenemos/i);
  });
  it('el catálogo de Enjoy lo presenta como módulo nuevo, con sus garantías y sin precio', () => {
    const t = JSON.parse(readFileSync('tenants/enjoy/tenant.json', 'utf8'));
    const m = t.catalog.find((c: { key: string }) => c.key === 'directo-moviles');
    expect(m.block_type).toBe('live-cams');
    expect(m.default_price).toBeNull();
    // Los «asset:» los cambia por su URL el alta del espacio.
    expect(liveCamsSchema.safeParse(JSON.parse(JSON.stringify(m.props).replaceAll('asset:', '/'))).success).toBe(true);
    expect(m.props.qrImage).toBe('asset:img/tabs/qr.webp');
    expect(m.props.badge).toBe('Módulo nuevo');
    expect(m.props.note).toMatch(/ensayo técnico/);
    expect(m.props.note).toMatch(/plan B/);
    const corp = t.market.find((s: { key: string }) => s.key === 'eventos-corporativos');
    expect(corp.proposal.modes.full).toContain('directo');
    expect(corp.proposal.modes.visual).toContain('directo');
    expect(corp.proposal.blocks.directo.module).toBe('directo-moviles');
  });
});
