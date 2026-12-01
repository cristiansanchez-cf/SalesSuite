import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { buildMcpServer } from './tools';
import type { AdminContext } from '../admin/auth';

/** Un CRM de mentira: accountSearch falla `fails` veces con un error que no es nuestro y luego encuentra una. */
function fakeAdmin(fails: number) {
  let calls = 0;
  const admin = {
    accounts: { kinds: async () => [] },
    crm: { accountSearch: async () => { calls++; if (calls <= fails) throw new Error('canceling statement due to statement timeout'); return [{ id: 'a1', name: 'Club Sol', zone: 'Valencia', kind: 'company', discarded: false, score: 1 }]; } },
  } as unknown as AdminContext;
  return { admin, calls: () => calls };
}

async function call(admin: AdminContext, log: Array<{ tool: string; isError: boolean; cause?: string }>) {
  const server = buildMcpServer(async () => admin, { space: 'Prueba', locale: 'es', log: (tool, _a, r) => log.push({ tool, isError: r.isError, cause: r.cause }) });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(b);
  const r = await client.callTool({ name: 'buscar_empresas', arguments: { texto: 'club' } });
  await client.close();
  return r as { isError?: boolean; content: Array<{ text: string }> } & Record<string, unknown>;
}

describe('MCP: fallos de un momento (SciScreen, 1-dic-2026)', () => {
  it('buscar: si falla una vez por algo de la base de datos, se reintenta y sale bien', async () => {
    const f = fakeAdmin(1), log: Array<{ tool: string; isError: boolean; cause?: string }> = [];
    const r = await call(f.admin, log);
    expect(r.isError).toBeFalsy();
    expect(r.content[0]!.text).toContain('Club Sol');
    expect(f.calls()).toBe(2);
    expect(log).toEqual([{ tool: 'buscar_empresas', isError: false, cause: undefined }]);
  });
  it('si falla también al reintentar: a su IA, el mensaje corto; al registro, lo que falló de verdad', async () => {
    const f = fakeAdmin(5), log: Array<{ tool: string; isError: boolean; cause?: string }> = [];
    const r = await call(f.admin, log);
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe('Algo ha fallado en el CRM; prueba de nuevo en un momento.');
    expect(r._cause).toBeUndefined();
    expect(log[0]!.cause).toContain('statement timeout · reintento: canceling statement');
  });
});
