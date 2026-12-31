/**
 * conectaia (TD-EVO-CALL-LOG-001) — la mutación `call_log` del app-state sale como evento (rc.9 la descartaba en silencio).
 * Ejecutar: npx tsx test/baileys-call-log.test.ts   (BAILEYS_DIR=… para probar contra otra copia)
 */
import assert from 'node:assert/strict';
import path from 'node:path';

(async () => {
  const DIR = path.resolve(process.env.BAILEYS_DIR ?? 'node_modules/baileys');
  const { processSyncAction } = await import(path.join(DIR, 'lib/Utils/chat-utils.js'));
  const { proto } = await import(path.join(DIR, 'lib/index.js'));
  const emitted: [string, any][] = [];
  const ev = { emit: (e: string, d: any) => emitted.push([e, d]) };
  const bytes = proto.SyncActionValue.encode({
    timestamp: 1, callLogAction: { callLogRecord: { callId: 'ABC', callResult: 0, duration: 200, startTime: 1798730000000, isIncoming: false } },
  }).finish();
  const index = ['call_log', '19170000000@s.whatsapp.net', 'ABC', '1'];
  for (const initial of [undefined, { accountSettings: {} }]) {
    emitted.length = 0;
    processSyncAction({ syncAction: { value: proto.SyncActionValue.decode(bytes) }, index }, ev, { id: 'x' }, initial, undefined);
    assert.equal(emitted.length, 1);
    assert.equal(emitted[0][0], 'conectaia.call-log');
    assert.deepEqual(emitted[0][1].index, index);
    assert.equal(emitted[0][1].record.callId, 'ABC');
    assert.equal(emitted[0][1].record.callResult, 0);
  }
  console.log('ok  - call_log sale como evento, en vivo y en la primera sincronización');
})().catch((e) => { console.log('FAIL-', e.message); process.exit(1); });
