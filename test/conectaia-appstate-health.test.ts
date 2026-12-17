/**
 * conectaia (TD-EVO-APPSTATE-HEALTH-001) — GET /chat/appStateHealth: ¿está frenada la agenda (app-state) de la instancia?
 *   - utils/conectaia-appstate-health.ts: foto de la memoria (más antiguo, colecciones, último pedido de recuperación) y reinicio.
 *   - parche chats.js: usa la memoria que pasa Evolution (sobrevive a reconexiones) y, si trae bloqueos, los vuelve a reintentar.
 *
 * Ejecutar: BAILEYS_DIR=/ruta/a/node_modules/baileys npx tsx test/conectaia-appstate-health.test.ts
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { appStateHealthSnapshot, createAppStateMemory, resetAppStateMemory } from '../src/utils/conectaia-appstate-health';

const DIR = path.resolve(process.env.BAILEYS_DIR ?? 'node_modules/baileys');
let failed = 0;
function t(name: string, fn: () => void) {
  try { fn(); console.log('ok  -', name); } catch (e) { failed++; console.log('FAIL-', name, '\n     ', (e as Error).message.split('\n')[0]); }
}

t('sin bloqueos => blocked=false, sin horas', () => {
  const mem = createAppStateMemory(Date.parse('2026-12-17T10:00:00Z'));
  const h = appStateHealthSnapshot(mem, true);
  assert.deepEqual(h, { connected: true, blocked: false, blockedSince: null, collections: [], lastRecoveryRequestAt: null, trackingSince: '2026-12-17T10:00:00.000Z' });
});

t('con bloqueos => el más antiguo, colecciones ordenadas, último pedido de recuperación', () => {
  const mem = createAppStateMemory(0);
  mem.blockedSince.set('regular_low', Date.parse('2026-12-16T15:00:00Z'));
  mem.blockedSince.set('critical_unblock_low', Date.parse('2026-12-16T14:15:00Z'));
  mem.recoveryRequestedAt.set('regular_low', Date.parse('2026-12-16T15:03:00Z'));
  mem.recoveryRequestedAt.set('critical_unblock_low', Date.parse('2026-12-16T14:18:00Z'));
  const h = appStateHealthSnapshot(mem, false);
  assert.equal(h.connected, false);
  assert.equal(h.blocked, true);
  assert.equal(h.blockedSince, '2026-12-16T14:15:00.000Z');
  assert.deepEqual(h.collections, ['critical_unblock_low', 'regular_low']);
  assert.equal(h.lastRecoveryRequestAt, '2026-12-16T15:03:00.000Z');
});

t('valores raros en la memoria no rompen la foto', () => {
  const mem = createAppStateMemory(0);
  mem.blockedSince.set('regular', Number.NaN);
  const h = appStateHealthSnapshot(mem, true);
  assert.equal(h.blocked, false);
  assert.equal(h.blockedSince, null);
});

t('reinicio tras logout: borra bloqueos y pedidos, mueve trackingSince', () => {
  const mem = createAppStateMemory(0);
  mem.blockedSince.set('regular', 1);
  mem.recoveryRequestedAt.set('regular', 2);
  resetAppStateMemory(mem, Date.parse('2026-12-17T16:19:00Z'));
  assert.equal(mem.blockedSince.size, 0);
  assert.equal(mem.recoveryRequestedAt.size, 0);
  assert.equal(appStateHealthSnapshot(mem, true).trackingSince, '2026-12-17T16:19:00.000Z');
});

// ── parche de Baileys: la memoria compartida ──────────────────────────────────────────────────────────────────────────────────────
const chatsSrc = readFileSync(path.join(DIR, 'lib/Socket/chats.js'), 'utf8');
const start = chatsSrc.indexOf('const conectaiaMemory = config.conectaiaAppStateMemory;');
const end = chatsSrc.indexOf('const conectaiaRecoveryTimers = new Map();');
t('chats.js lee config.conectaiaAppStateMemory', () => {
  assert.ok(start > 0 && end > start, 'falta el bloque de la memoria compartida en chats.js');
});
const block = chatsSrc.slice(start, end);
const build = new Function('config', `${block}; return { conectaiaBlockedSince, conectaiaRecoveryRequestedAt, conectaiaBlockedCollections };`) as (
  c: Record<string, unknown>,
) => { conectaiaBlockedSince: Map<string, number>; conectaiaRecoveryRequestedAt: Map<string, number>; conectaiaBlockedCollections: Set<string> };

t('con memoria: el socket usa los MISMOS mapas (sobrevive a la reconexión) y retoma los bloqueos', () => {
  const mem = createAppStateMemory(0);
  mem.blockedSince.set('critical_unblock_low', 123);
  const s = build({ conectaiaAppStateMemory: mem });
  assert.equal(s.conectaiaBlockedSince, mem.blockedSince);
  assert.equal(s.conectaiaRecoveryRequestedAt, mem.recoveryRequestedAt);
  assert.deepEqual([...s.conectaiaBlockedCollections], ['critical_unblock_low']);
  s.conectaiaBlockedSince.set('regular', 456); // lo que anota el socket lo ve Evolution
  assert.equal(appStateHealthSnapshot(mem, true).collections.length, 2);
});

t('sin memoria (Baileys suelto): mapas propios, como antes', () => {
  const s = build({});
  assert.equal(s.conectaiaBlockedSince.size, 0);
  assert.equal(s.conectaiaBlockedCollections.size, 0);
});

if (failed) { console.error(`\n${failed} prueba(s) FALLARON`); process.exit(1); }
console.log('\ntodas las pruebas pasaron');
