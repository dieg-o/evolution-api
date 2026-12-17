/**
 * conectaia — TD-EVO-APPSTATE-RECOVERY-001. Si el teléfono no manda la clave de app-state que falta (Dec 16: pedimos "AAAAAFuG",
 * respondió con "AF8AAFuE"), la colección (agenda) queda frenada para siempre. Como WA Web y whatsmeow, se escala a una
 * «recuperación fatal»: se le pide al teléfono la foto completa de la colección en texto plano y se aplica.
 *   - messages-recv.js: requestAppStateRecovery → PeerDataOperationRequest COMPANION_SYNCD_SNAPSHOT_FATAL_RECOVERY.
 *   - chats.js: recuerda desde cuándo está frenada; a los 3 min (o al llegar una clave que no arregla nada) pide la recuperación
 *     (20 min de espera por colección); reintento cada 10 min mientras siga frenada; aplica la respuesta y vuelve a sincronizar.
 *   - process-message.js: la respuesta llega como PEER_DATA_OPERATION_REQUEST_RESPONSE_MESSAGE; registra todas las claves de un
 *     APP_STATE_SYNC_KEY_SHARE y no guarda las vacías.
 *
 * Ejecutar: npx tsx test/baileys-appstate-recovery.test.ts   |   BAILEYS_DIR=/ruta/a/baileys-sin-parche npx tsx ... (debe FALLAR)
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const DIR = path.resolve(process.env.BAILEYS_DIR ?? 'node_modules/baileys');
const chatsSrc = readFileSync(path.join(DIR, 'lib/Socket/chats.js'), 'utf8');
const recvSrc = readFileSync(path.join(DIR, 'lib/Socket/messages-recv.js'), 'utf8');

function slice(src: string, file: string, startMarker: string, endMarker: string): string {
  const a = src.indexOf(startMarker);
  assert.ok(a >= 0, `no existe en ${file}: ${startMarker}`);
  const b = src.indexOf(endMarker, a);
  assert.ok(b > a, `no se encontró el fin de: ${startMarker}`);
  return src.slice(a, b);
}

/** captura las líneas `[appstate] {...}` que escribe appstateLog en stdout */
async function captureAppstate<T>(fn: () => Promise<T>): Promise<{ result: T; events: any[] }> {
  const events: any[] = [];
  const orig = process.stdout.write.bind(process.stdout);
  (process.stdout as any).write = (chunk: any, ...rest: any[]) => {
    const s = String(chunk);
    if (s.startsWith('[appstate] ')) { events.push(JSON.parse(s.slice(11))); return true; }
    return orig(chunk, ...rest);
  };
  try { return { result: await fn(), events }; } finally { (process.stdout as any).write = orig; }
}

const COLLECTION = 'critical_unblock_low';
const KEY_ID = 'AF8AAFuE';
const MISSING_KEY_ID = 'AAAAAFuG';
const ME = '56912345678:12@s.whatsapp.net';

async function main() {
  const { proto } = await import(pathToFileURL(path.join(DIR, 'lib/index.js')).href);
  const chatUtils = await import(pathToFileURL(path.join(DIR, 'lib/Utils/chat-utils.js')).href);
  const recovery = await import(pathToFileURL(path.join(DIR, 'lib/Utils/conectaia-appstate-recovery.js')).href);
  const { summarizeContactMutations } = await import(pathToFileURL(path.join(DIR, 'lib/Utils/conectaia-appstate-log.js')).href);
  const { default: processMessage } = await import(pathToFileURL(path.join(DIR, 'lib/Utils/process-message.js')).href);

  // 1. El pedido viaja como protocolMessage PEER_DATA_OPERATION_REQUEST_MESSAGE con el tipo 8 y la colección
  const pdo = recovery.buildFatalRecoveryRequest(COLLECTION, 1_800_000_123_456);
  const wire = proto.Message.decode(proto.Message.encode({
    protocolMessage: { type: proto.Message.ProtocolMessage.Type.PEER_DATA_OPERATION_REQUEST_MESSAGE, peerDataOperationRequestMessage: pdo },
  }).finish());
  const req = wire.protocolMessage.peerDataOperationRequestMessage;
  assert.equal(req.peerDataOperationRequestType, 8);
  assert.equal(req.peerDataOperationRequestType, proto.Message.PeerDataOperationRequestType.COMPANION_SYNCD_SNAPSHOT_FATAL_RECOVERY);
  assert.equal(req.syncdCollectionFatalRecoveryRequest.collectionName, COLLECTION);
  assert.equal(Number(req.syncdCollectionFatalRecoveryRequest.timestamp), 1_800_000_123);
  // messages-recv lo manda con sendPeerDataOperationMessage y lo deja en el hook
  assert.match(recvSrc, /const requestAppStateRecovery = async \(collectionName\) =>[\s\S]{0,40}sendPeerDataOperationMessage\(buildFatalRecoveryRequest\(collectionName\)\)/);
  assert.match(recvSrc, /sock\.conectaiaAppStateHooks\.requestRecovery = requestAppStateRecovery/);

  // 2. Estado real armado por Baileys: dos contactos con la clave que sí tenemos (encodeSyncdPatch = lo que haría el teléfono)
  const keyData = randomBytes(32);
  const keys: Record<string, any> = { [KEY_ID]: { keyData, fingerprint: {}, timestamp: 1 } };
  const getKey = async (id: string) => keys[id];
  let state: any = chatUtils.newLTHashState();
  const records: any[] = [];
  const contacts = [
    { jid: '56944280425@s.whatsapp.net', name: 'Prueba Agenda' },
    { jid: '56911112222@s.whatsapp.net', name: 'Otro' },
  ];
  for (const c of contacts) {
    const syncAction = { timestamp: 1_800_000_000_000, contactAction: { fullName: c.name, firstName: c.name.split(' ')[0] } };
    const index = ['contact', c.jid];
    const { patch, state: next } = await chatUtils.encodeSyncdPatch(
      { type: COLLECTION, index, syncAction, apiVersion: 2, operation: proto.SyncdMutation.SyncdOperation.SET }, KEY_ID, state, getKey,
    );
    state = next;
    const valueMac = Buffer.from(patch.mutations[0].record.value.blob).subarray(-32);
    records.push({
      value: { index: Buffer.from(JSON.stringify(index)), value: syncAction, padding: new Uint8Array(0), version: 2 },
      keyId: Buffer.from(KEY_ID, 'base64'),
      mac: valueMac,
    });
  }
  const recoveredVersion = 80;
  const snapshot = recovery.encodeSyncdSnapshotRecovery({ version: recoveredVersion, collectionName: COLLECTION, records, lthash: state.hash });

  // 3. Decodifica plano y gzip, y arma el MISMO estado que Baileys (índices y LTHash)
  for (const response of [
    { collectionSnapshot: snapshot, isCompressed: false },
    { collectionSnapshot: gzipSync(snapshot), isCompressed: true },
  ]) {
    const prepared = await recovery.prepareSnapshotRecovery({ response, getAppStateSyncKey: getKey, getCurrentVersion: async () => 56 });
    assert.equal(prepared.collection, COLLECTION);
    assert.equal(prepared.version, recoveredVersion);
    assert.equal(prepared.records, 2);
    assert.equal(prepared.missingKeyRecords, 0);
    assert.deepEqual(prepared.state.hash, state.hash);
    assert.deepEqual(
      Object.fromEntries(Object.entries(prepared.state.indexValueMap).map(([k, v]: any) => [k, Buffer.from(v.valueMac).toString('base64')])),
      Object.fromEntries(Object.entries(state.indexValueMap).map(([k, v]: any) => [k, Buffer.from(v.valueMac).toString('base64')])),
    );
    assert.equal(prepared.mutations.length, 2);
    assert.deepEqual(prepared.mutations[0].index, ['contact', contacts[0].jid]);
    assert.equal(prepared.mutations[0].syncAction.value.contactAction.fullName, 'Prueba Agenda');
  }

  // 4. Un parche posterior del servidor (edita el primer contacto) valida sus MAC sobre el estado recuperado
  const prepared = await recovery.prepareSnapshotRecovery({
    response: { collectionSnapshot: snapshot }, getAppStateSyncKey: getKey, getCurrentVersion: async () => undefined,
  });
  const serverState = { ...state, version: recoveredVersion };
  const { patch: nextPatch } = await chatUtils.encodeSyncdPatch(
    { type: COLLECTION, index: ['contact', contacts[0].jid], syncAction: { timestamp: 1_800_000_100_000, contactAction: { fullName: 'Prueba Editada' } }, apiVersion: 2, operation: proto.SyncdMutation.SyncdOperation.SET },
    KEY_ID, serverState, getKey,
  );
  const decoded = await chatUtils.decodePatches(
    COLLECTION, [{ ...nextPatch, version: { version: recoveredVersion + 1 } }], prepared.state, getKey, {}, recoveredVersion, undefined, true,
  );
  assert.equal(decoded.state.version, recoveredVersion + 1);
  assert.equal(Object.values(decoded.mutationMap).length, 1);
  assert.equal((Object.values(decoded.mutationMap)[0] as any).syncAction.value.contactAction.fullName, 'Prueba Editada');

  // 5. No retrocede: si ya estamos en esa versión o más, se ignora
  const skipped = await recovery.prepareSnapshotRecovery({ response: { collectionSnapshot: snapshot }, getAppStateSyncKey: getKey, getCurrentVersion: async () => 80 });
  assert.equal(skipped.skipped, 'not_newer');

  // 6. Registros con una clave que no tenemos: los nombres llegan igual, pero se marcan (el estado no debe guardarse)
  const mixed = recovery.encodeSyncdSnapshotRecovery({
    version: recoveredVersion, collectionName: COLLECTION, lthash: state.hash,
    records: [records[0], { ...records[1], keyId: Buffer.from(MISSING_KEY_ID, 'base64') }],
  });
  const partial = await recovery.prepareSnapshotRecovery({ response: { collectionSnapshot: mixed }, getAppStateSyncKey: getKey, getCurrentVersion: async () => 56 });
  assert.equal(partial.missingKeyRecords, 1);
  assert.deepEqual(partial.missingKeyIds, [MISSING_KEY_ID]);
  assert.equal(partial.mutations.length, 2);
  // respuestas rotas
  await assert.rejects(() => recovery.prepareSnapshotRecovery({ response: { collectionSnapshot: Buffer.alloc(0) }, getAppStateSyncKey: getKey, getCurrentVersion: async () => 1 }));
  await assert.rejects(() => recovery.prepareSnapshotRecovery({
    response: { collectionSnapshot: recovery.encodeSyncdSnapshotRecovery({ version: 3, collectionName: COLLECTION, records: [], lthash: Buffer.alloc(10) }) },
    getAppStateSyncKey: getKey, getCurrentVersion: async () => 1,
  }), /lthash/);

  // 7. chats.js aplica la respuesta: guarda el estado sólo si está completo, emite los contactos, desbloquea y resincroniza
  const applySrc = slice(chatsSrc, 'chats.js', 'const conectaiaApplyFatalRecovery = ev.createBufferedFunction(', 'const conectaiaOnFatalRecovery');
  async function runApply(response: any, currentVersion: number) {
    const saved: any[] = [];
    const applied: any[] = [];
    const unblocked: any[] = [];
    const resyncs: any[] = [];
    const fn = new Function(
      'ev', 'prepareSnapshotRecovery', 'getAppStateSyncKey', 'authState', 'newAppStateChunkHandler', 'appstateLog', 'summarizeContactMutations',
      'conectaiaMarkUnblocked', 'resyncAppState', 'onUnexpectedError',
      `${applySrc}; return conectaiaApplyFatalRecovery;`,
    )(
      { createBufferedFunction: (f: any) => f }, recovery.prepareSnapshotRecovery, getKey,
      {
        creds: { me: { id: ME } },
        keys: {
          get: async (_t: string, ids: string[]) => ({ [ids[0]]: { version: currentVersion } }),
          set: async (data: any) => saved.push(data),
          transaction: async (work: any) => work(),
        },
      },
      () => ({ onMutation: (m: any) => applied.push(m) }),
      (e: string, f: any) => logs.push({ e, ...f }), summarizeContactMutations,
      (name: string, via: string) => unblocked.push({ name, via }),
      (cols: string[], init: boolean) => { resyncs.push({ cols, init }); return Promise.resolve(); }, () => {},
    );
    const logs: any[] = [];
    await fn(response);
    return { saved, applied, unblocked, resyncs, logs };
  }
  const full = await runApply({ collectionSnapshot: gzipSync(snapshot), isCompressed: true }, 56);
  assert.equal(full.saved.length, 1);
  assert.equal(full.saved[0]['app-state-sync-version'][COLLECTION].version, recoveredVersion);
  assert.equal(full.applied.length, 2);
  assert.deepEqual(full.unblocked, [{ name: COLLECTION, via: 'recovery' }]);
  assert.deepEqual(full.resyncs, [{ cols: [COLLECTION], init: false }]);
  const appliedLog = full.logs.find(l => l.e === 'recovery_applied');
  assert.ok(appliedLog);
  assert.equal(appliedLog.stateSaved, true);
  assert.equal(appliedLog.contactActions, 2);
  assert.ok(!JSON.stringify(full.logs).includes('Prueba'), 'los registros nunca llevan nombres');

  const half = await runApply({ collectionSnapshot: mixed }, 56);
  assert.equal(half.saved.length, 0, 'estado incompleto: no se guarda');
  assert.equal(half.applied.length, 2, 'los nombres se aplican igual');
  assert.equal(half.unblocked.length, 0);
  assert.equal(half.resyncs.length, 0);

  const stale = await runApply({ collectionSnapshot: snapshot }, 90);
  assert.equal(stale.saved.length + stale.applied.length + stale.resyncs.length, 0);
  assert.ok(stale.logs.some(l => l.e === 'recovery_skipped'));

  const broken = await runApply({ collectionSnapshot: Buffer.from([1, 2, 3]) }, 56);
  assert.ok(broken.logs.some(l => l.e === 'recovery_error'));

  // 8. Escalamiento: a los 3 min de frenada se pide la foto completa, con 20 min de espera por colección
  const escSrc = slice(chatsSrc, 'chats.js', 'function conectaiaMarkUnblocked(name, via) {', '/** respuesta del teléfono');
  assert.match(chatsSrc, /const CONECTAIA_RECOVERY_AFTER_MS = 3 \* 60 \* 1000;/);
  assert.match(chatsSrc, /const CONECTAIA_RECOVERY_COOLDOWN_MS = 20 \* 60 \* 1000;/);
  const blockedSince = new Map<string, number>();
  const blockedCollections = new Set<string>();
  const timers = new Map<string, any>();
  const requestedAt = new Map<string, number>();
  const sent: string[] = [];
  const escLogs: any[] = [];
  const pending: Array<{ fn: () => void; at: number }> = [];
  let now = 1_800_000_000_000;
  const esc = new Function(
    'conectaiaBlockedSince', 'conectaiaBlockedCollections', 'conectaiaRecoveryTimers', 'conectaiaRecoveryRequestedAt', 'conectaiaAppStateHooks',
    'CONECTAIA_RECOVERY_AFTER_MS', 'CONECTAIA_RECOVERY_COOLDOWN_MS', 'appstateLog', 'setTimeout', 'clearTimeout', 'Date',
    `${escSrc}; return { conectaiaMarkUnblocked, conectaiaMaybeRequestRecovery };`,
  )(
    blockedSince, blockedCollections, timers, requestedAt, { requestRecovery: async (n: string) => { sent.push(n); return 'PDO1'; } },
    3 * 60 * 1000, 20 * 60 * 1000, (e: string, f: any) => escLogs.push({ e, ...f }),
    (fn: () => void, ms: number) => { const t = { fn, at: now + ms }; pending.push(t); return t; },
    (t: any) => { const i = pending.indexOf(t); if (i >= 0) pending.splice(i, 1); },
    Object.assign(class extends Date {}, { now: () => now }),
  );
  const flush = () => new Promise(r => setImmediate(r));
  esc.conectaiaMaybeRequestRecovery(COLLECTION);
  assert.equal(pending.length, 0, 'sin frenar no hace nada');
  blockedSince.set(COLLECTION, now);
  blockedCollections.add(COLLECTION);
  esc.conectaiaMaybeRequestRecovery(COLLECTION);
  esc.conectaiaMaybeRequestRecovery(COLLECTION);
  assert.equal(pending.length, 1, 'un solo temporizador');
  assert.equal(pending[0].at - now, 3 * 60 * 1000);
  assert.equal(sent.length, 0);
  now += 3 * 60 * 1000;
  pending.shift()!.fn();
  await flush();
  assert.deepEqual(sent, [COLLECTION]);
  assert.ok(escLogs.some(l => l.e === 'recovery_request_sent' && l.msgId === 'PDO1'));
  // llega otra clave que no sirve, sigue frenada: no se repite antes de 20 min
  now += 5 * 60 * 1000;
  esc.conectaiaMaybeRequestRecovery(COLLECTION);
  await flush();
  assert.equal(sent.length, 1);
  assert.ok(escLogs.some(l => l.e === 'recovery_request_skipped'));
  now += 20 * 60 * 1000;
  esc.conectaiaMaybeRequestRecovery(COLLECTION);
  await flush();
  assert.equal(sent.length, 2);
  // al desbloquear se limpia todo y se registra cuánto estuvo frenada
  esc.conectaiaMaybeRequestRecovery('regular_low');
  blockedSince.set('regular_low', now);
  esc.conectaiaMaybeRequestRecovery('regular_low');
  assert.equal(pending.length, 1);
  esc.conectaiaMarkUnblocked('regular_low', 'resync');
  assert.equal(pending.length, 0, 'temporizador cancelado');
  esc.conectaiaMarkUnblocked(COLLECTION, 'recovery');
  assert.equal(blockedSince.size, 0);
  assert.equal(blockedCollections.size, 0);
  assert.ok(escLogs.some(l => l.e === 'unblocked' && l.collection === COLLECTION && l.blockedMs === 28 * 60 * 1000));

  // 9. Cableado en chats.js: bloqueo recuerda desde cuándo, éxito desbloquea, reintento periódico y respuesta desde processMessage
  assert.match(chatsSrc, /conectaiaBlockedSince\.set\(name, Date\.now\(\)\)/);
  assert.match(chatsSrc, /collectionsToHandle\.delete\(name\);\s*conectaiaMarkUnblocked\(name, 'resync'\);/);
  assert.match(chatsSrc, /for \(const name of conectaiaBlockedNow\) \{\s*conectaiaMaybeRequestRecovery\(name\);/);
  assert.match(chatsSrc, /onConectaiaFatalRecovery: conectaiaOnFatalRecovery/);
  assert.match(chatsSrc, /const CONECTAIA_BLOCKED_RETRY_MS = 10 \* 60 \* 1000;/);
  assert.match(chatsSrc, /appstateLog\('blocked_retry'/);
  assert.match(chatsSrc, /clearInterval\(conectaiaBlockedRetryInterval\)/);

  // 10. processMessage: la respuesta del teléfono llega a chats.js; si no viene de nosotros se descarta
  const recoveryMsg = (fromMe: boolean) => ({
    key: { remoteJid: '56912345678@s.whatsapp.net', fromMe, id: fromMe ? 'R1' : 'R2' },
    messageTimestamp: 1_800_000_000,
    message: {
      protocolMessage: {
        type: proto.Message.ProtocolMessage.Type.PEER_DATA_OPERATION_REQUEST_RESPONSE_MESSAGE,
        peerDataOperationRequestResponseMessage: {
          peerDataOperationRequestType: 8,
          stanzaId: 'PDO1',
          peerDataOperationResult: [{ syncdSnapshotFatalRecoveryResponse: { collectionSnapshot: gzipSync(snapshot), isCompressed: true } }],
        },
      },
    },
  });
  const emitted: any[] = [];
  const baseOpts = (got: any[]) => ({
    shouldProcessHistoryMsg: false, ev: { emit: (e: string, d: any) => emitted.push({ e, d }) }, creds: { me: { id: ME } },
    signalRepository: {}, keyStore: { transaction: async (w: any) => w(), set: async () => {} }, logger: { info() {}, warn() {}, debug() {} },
    options: {}, getMessage: async () => undefined, onConectaiaFatalRecovery: (r: any) => got.push(r),
  });
  const got: any[] = [];
  const { events: pdoEvents } = await captureAppstate(() => processMessage(recoveryMsg(true), baseOpts(got)));
  assert.equal(got.length, 1);
  assert.equal(got[0].isCompressed, true);
  assert.ok(pdoEvents.some(e => e.event === 'recovery_response_received' && e.compressed === true));
  const gotSpoof: any[] = [];
  await processMessage(recoveryMsg(false), baseOpts(gotSpoof));
  assert.equal(gotSpoof.length, 0, 'una respuesta falsificada desde otro número no se aplica');

  // 11. APP_STATE_SYNC_KEY_SHARE: se registran todas las claves; las vacías no se guardan ni disparan reintento
  const stored: Record<string, any> = {};
  const shareOpts = () => ({
    ...baseOpts([]),
    keyStore: { transaction: async (w: any) => w(), set: async (d: any) => Object.assign(stored, d['app-state-sync-key']) },
  });
  const shareMsg = (shareKeys: any[]) => ({
    key: { remoteJid: '56912345678@s.whatsapp.net', fromMe: true, id: 'K1' },
    messageTimestamp: 1_800_000_000,
    message: { protocolMessage: { type: proto.Message.ProtocolMessage.Type.APP_STATE_SYNC_KEY_SHARE, appStateSyncKeyShare: { keys: shareKeys } } },
  });
  emitted.length = 0;
  const { events: shareEvents } = await captureAppstate(() => processMessage(shareMsg([
    { keyId: { keyId: Buffer.from(MISSING_KEY_ID, 'base64') }, keyData: { keyData: new Uint8Array(0) } },
    { keyId: { keyId: Buffer.from(KEY_ID, 'base64') }, keyData: { keyData, fingerprint: {}, timestamp: 2 } },
  ]), shareOpts()));
  const share = shareEvents.find(e => e.event === 'key_share_received');
  assert.ok(share);
  assert.deepEqual(share.keyIds, [MISSING_KEY_ID, KEY_ID]);
  assert.deepEqual(share.emptyKeyIds, [MISSING_KEY_ID]);
  assert.ok(!(MISSING_KEY_ID in stored), 'una clave vacía no se guarda');
  assert.ok(KEY_ID in stored);
  assert.deepEqual(emitted.filter(x => x.e === 'creds.update').map(x => x.d), [{ myAppStateKeyId: KEY_ID }]);
  assert.ok(!JSON.stringify(shareEvents).includes(keyData.toString('base64')), 'nunca se registra el contenido de la clave');
  emitted.length = 0;
  await captureAppstate(() => processMessage(shareMsg([
    { keyId: { keyId: Buffer.from(MISSING_KEY_ID, 'base64') }, keyData: {} },
  ]), shareOpts()));
  assert.equal(emitted.filter(x => x.e === 'creds.update').length, 0, 'sólo claves vacías: no se reintenta');

  console.log('OK baileys-appstate-recovery');
}

main().catch((e) => { console.error('FAIL', e?.stack ?? e); process.exit(1); });
