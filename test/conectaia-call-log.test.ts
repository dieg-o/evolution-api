/**
 * conectaia (TD-EVO-CALL-LOG-001) — llamadas hechas desde el teléfono, leídas del registro de llamadas (app-state `call_log`).
 * Ejecutar: npx tsx test/conectaia-call-log.test.ts
 */
import assert from 'node:assert/strict';

import { CALL_LOG_READ_FIELD, rereadCallLog } from '../src/utils/conectaia-appstate-relink';
import { callLogEntry, callLogShape } from '../src/utils/conectaia-call-log';

const ME = { id: '56900000000:94@s.whatsapp.net', lid: '111222333:94@lid' };
const NOW = 1798730000;
const PEER = '19170000000@s.whatsapp.net';
const long = (n: number) => ({ toNumber: () => n });
const rec = (over: Record<string, unknown> = {}) => ({
  callResult: 0, duration: long(200), startTime: long((NOW - 60) * 1000), isIncoming: false, isVideo: false,
  callId: 'ABC', callCreatorJid: '111222333@lid', groupJid: null, participants: [{ userJid: PEER }], ...over,
});
const entry = (over: Record<string, unknown> = {}, index: unknown = ['call_log', PEER, 'ABC', '1']) =>
  callLogEntry({ index, record: rec(over) as never }, ME, NOW) as any;

let failed = 0;
async function t(name: string, fn: () => Promise<void> | void) {
  try { await fn(); console.log('ok  -', name); } catch (e) { failed++; console.log('FAIL-', name, (e as Error).message); }
}

(async () => {
  await t('llamada hecha y contestada', () => {
    assert.deepEqual(entry(), { id: 'ABC', remoteJid: PEER, startedAt: NOW - 60, durationSecs: 200, isVideo: false, outcome: 'answered' });
  });
  await t('hora en segundos o en milisegundos', () => {
    assert.equal(entry({ startTime: NOW - 60 }).startedAt, NOW - 60);
    assert.equal(entry({ startTime: (NOW - 60) * 1000 }).startedAt, NOW - 60);
  });
  await t('no contestada (rechazada, cancelada, perdida, no disponible) / resultado desconocido', () => {
    for (const callResult of [1, 2, 4, 6, 9]) assert.equal(entry({ callResult, duration: 0 }).outcome, 'no_answer');
    assert.equal(entry({ callResult: null, duration: null }).outcome, null);
    assert.equal(entry({ callResult: 8, duration: 0 }).outcome, null);
  });
  await t('entrante: manda quién la creó, aunque isIncoming diga false', () => {
    assert.equal(entry({ callCreatorJid: '999@lid', isIncoming: false }), 'incoming');
    assert.equal(entry({ callCreatorJid: '56900000000@s.whatsapp.net', isIncoming: true }).id, 'ABC');
    assert.equal(entry({ callCreatorJid: null, isIncoming: null }), 'incoming');
    assert.equal(entry({ callCreatorJid: null, isIncoming: false }).id, 'ABC');
  });
  await t('la otra persona: participantes sin mí, y si no el índice', () => {
    assert.equal(entry({ participants: [{ userJid: '111222333:2@lid' }, { userJid: '777:3@lid' }] }).remoteJid, '777@lid');
    assert.equal(entry({ participants: [] }).remoteJid, PEER);
    assert.equal(entry({ participants: [] }, ['call_log', 'ABC']), 'incomplete');
  });
  await t('grupales, enlaces, sin terminar, viejas e incompletas no salen', () => {
    assert.equal(entry({ groupJid: '1@g.us' }), 'group');
    assert.equal(entry({ isCallLink: true }), 'group');
    assert.equal(entry({ participants: [{ userJid: '7@lid' }, { userJid: '8@lid' }] }), 'group');
    assert.equal(entry({ callResult: 10 }), 'unfinished');
    assert.equal(entry({ startTime: NOW - 91 * 86400 }), 'old');
    assert.equal(entry({ startTime: 0 }), 'incomplete');
    assert.equal(entry({ callId: '' }), 'incomplete');
    assert.equal(callLogEntry({ index: [], record: null }, ME, NOW), 'incomplete');
  });
  await t('el log no lleva números', () => {
    const shape = callLogShape({ index: ['call_log', PEER, 'ABCDEF', '1'], record: rec() as never });
    assert.ok(!/\d{6}/.test(shape), shape);
    assert.match(shape, /index=pn,id,1 creator=lid/);
  });
  await t('relectura: una sola vez por sesión; si falla se reintenta', async () => {
    const marks = new Map<string, unknown>();
    const calls: unknown[] = [];
    let fail = true;
    const deps = {
      cache: { hGet: async (_: string, f: string) => marks.get(f) ?? null, hSet: async (_: string, f: string, v: unknown) => { marks.set(f, v); } },
      sessionId: 'a',
      setKeys: async (d: unknown) => { calls.push(d); },
      resync: async (n: string[], initial: boolean) => { if (fail) throw new Error('red'); calls.push([n, initial]); },
    };
    await assert.rejects(rereadCallLog(deps));
    assert.equal(marks.has(CALL_LOG_READ_FIELD), false);
    fail = false; calls.length = 0;
    assert.equal(await rereadCallLog(deps), true);
    assert.deepEqual(calls, [{ 'app-state-sync-version': { regular: null } }, [['regular'], true]]);
    assert.equal(await rereadCallLog(deps), false);
  });
  if (failed) process.exit(1);
})();
