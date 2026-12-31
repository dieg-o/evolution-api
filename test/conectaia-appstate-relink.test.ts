/**
 * conectaia (TD-EVO-APPSTATE-RELINK-001) — al volver a vincular no se heredan las versiones de agenda de la sesión anterior.
 * Ejecutar: npx tsx test/conectaia-appstate-relink.test.ts
 */
import assert from 'node:assert/strict';

import { CALL_LOG_READ_FIELD, CLEAN_SESSION_FIELD, repairInheritedAppState, startCleanSession } from '../src/utils/conectaia-appstate-relink';

function fakeCache(initial: Record<string, Record<string, unknown>> = {}) {
  const store = new Map(Object.entries(initial).map(([k, v]) => [k, new Map(Object.entries(v))]));
  return {
    store,
    hGet: async (k: string, f: string) => store.get(k)?.get(f) ?? null,
    hSet: async (k: string, f: string, v: unknown) => {
      if (!store.has(k)) store.set(k, new Map());
      store.get(k)!.set(f, v);
    },
    delete: async (k: string) => store.delete(k),
  };
}
const OLD = { 'app-state-sync-version-critical_unblock_low': { version: 99 }, 'session-x': 'vieja' };

let failed = 0;
async function t(name: string, fn: () => Promise<void>) {
  try { await fn(); console.log('ok  -', name); } catch (e) { failed++; console.log('FAIL-', name, (e as Error).message); }
}

(async () => {
  await t('vinculación nueva: se borra lo heredado y queda la marca; otra instancia no se toca', async () => {
    const c = fakeCache({ a: OLD, b: OLD });
    assert.equal(await startCleanSession(c, 'a', async () => null), true);
    assert.deepEqual([...c.store.get('a')!.keys()], [CLEAN_SESSION_FIELD, CALL_LOG_READ_FIELD]);
    assert.equal(c.store.get('b')!.size, 2);
  });
  await t('hay sesión guardada o la base falla: no se borra nada', async () => {
    const c = fakeCache({ a: OLD });
    assert.equal(await startCleanSession(c, 'a', async () => ({ id: 1 })), false);
    assert.equal(await startCleanSession(c, 'a', async () => { throw new Error('db'); }), false);
    assert.equal(c.store.get('a')!.size, 2);
  });
  await t('sesión sin marca: relee agenda y archivados una sola vez', async () => {
    const c = fakeCache({ a: OLD });
    const calls: unknown[] = [];
    const deps = {
      cache: c, sessionId: 'a',
      setKeys: async (d: unknown) => { calls.push(d); },
      resync: async (n: string[], initial: boolean) => { calls.push([n, initial]); },
    };
    assert.equal(await repairInheritedAppState(deps), true);
    assert.deepEqual(calls, [
      { 'app-state-sync-version': { critical_unblock_low: null, regular_low: null } },
      [['critical_unblock_low', 'regular_low'], true],
    ]);
    assert.equal(await repairInheritedAppState(deps), false);
    assert.equal(calls.length, 2);
  });
  await t('si la relectura falla no queda marcada y se reintenta', async () => {
    const c = fakeCache({ a: OLD });
    const deps = { cache: c, sessionId: 'a', setKeys: async () => {}, resync: async () => { throw new Error('red'); } };
    await assert.rejects(repairInheritedAppState(deps));
    assert.equal(await c.hGet('a', CLEAN_SESSION_FIELD), null);
  });
  if (failed) process.exit(1);
})();
