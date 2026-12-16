/**
 * conectaia — TD-EVO-APPSTATE-KEY-001. WhatsApp cambia de vez en cuando la clave con que cifra el app-state (agenda, archivados…).
 * Si Evolution no recibe la nueva clave, Baileys 7.0.0-rc.9 falla con «failed to find key "…" to decode patch», lo marca como
 * irrecuperable, borra la versión y nunca pide la clave: desde ahí ningún contacto nuevo de la agenda llega a ConectaIA.
 * Arreglo (como WA Web / whatsmeow / Baileys 7.2.x):
 *   - chats.js: con clave faltante NO se borra la versión; la colección queda bloqueada y se pide la clave al teléfono;
 *     al llegar una clave (creds.update myAppStateKeyId) se reintentan sólo las colecciones bloqueadas.
 *   - messages-recv.js: requestAppStateSyncKeys → protocolMessage APP_STATE_SYNC_KEY_REQUEST, mensaje «peer» a nuestro número,
 *     con 10 minutos de espera por clave.
 *
 * Ejecutar: npx tsx test/baileys-appstate-key-request.test.ts   |   BAILEYS_DIR=/ruta/a/baileys-sin-parche npx tsx ... (debe FALLAR)
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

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

async function main() {
  const { proto } = await import(pathToFileURL(path.join(DIR, 'lib/index.js')).href);
  const chatUtils = await import(pathToFileURL(path.join(DIR, 'lib/Utils/chat-utils.js')).href);
  const { jidNormalizedUser } = await import(pathToFileURL(path.join(DIR, 'lib/WABinary/index.js')).href);
  const { Boom } = await import('@hapi/boom');

  // 1. El error REAL de rc.9 con clave faltante se reconoce y se saca el id de la clave
  const missingIdSrc = slice(chatsSrc, 'chats.js', 'const conectaiaMissingKeyId =', ';\n');
  const conectaiaMissingKeyId = new Function(`${missingIdSrc}; return conectaiaMissingKeyId;`)();
  const keyIdBytes = Buffer.from('AAAAAFuG', 'base64');
  let realError: any;
  try {
    await chatUtils.decodeSyncdPatch(
      { keyId: { id: keyIdBytes }, mutations: [], snapshotMac: Buffer.alloc(32), version: { version: 57 } },
      'critical_unblock_low', { version: 56, hash: Buffer.alloc(128), indexValueMap: {} }, async () => undefined, () => {}, true,
    );
  } catch (e) { realError = e; }
  assert.ok(realError, 'decodeSyncdPatch no falló sin clave');
  assert.equal(conectaiaMissingKeyId(realError), 'AAAAAFuG');
  assert.equal(conectaiaMissingKeyId(new Error('bad decrypt')), undefined);
  assert.equal(conectaiaMissingKeyId(undefined), undefined);

  // 2. En el catch del resync, la clave faltante sale ANTES de borrar la versión (rc.9 la ponía en null)
  const catchSrc = slice(chatsSrc, 'chats.js', 'const conectaiaMissingKey = conectaiaMissingKeyId(error);', "'app-state-sync-version': { [name]: null }");
  assert.match(catchSrc, /conectaiaBlockedCollections\.add\(name\)/);
  assert.match(catchSrc, /collectionsToHandle\.delete\(name\);\s*continue;/);

  // 3. Al llegar una clave se reintentan sólo las colecciones bloqueadas, una vez
  const listenerSrc = slice(chatsSrc, 'chats.js', "ev.on('creds.update', ({ myAppStateKeyId }) => {", "ev.on('connection.update'");
  const listeners: Array<(u: any) => void> = [];
  const resyncCalls: any[] = [];
  const blocked = new Set<string>(['critical_unblock_low', 'regular_low']);
  const logs: any[] = [];
  new Function('ev', 'conectaiaBlockedCollections', 'appstateLog', 'resyncAppState', 'onUnexpectedError', listenerSrc)(
    { on: (_e: string, fn: any) => listeners.push(fn) }, blocked, (e: string, f: any) => logs.push({ e, ...f }),
    (cols: string[], init: boolean) => { resyncCalls.push({ cols, init }); return Promise.resolve(); }, () => {},
  );
  assert.equal(listeners.length, 1);
  listeners[0]({ me: { id: 'x' } });
  assert.equal(resyncCalls.length, 0, 'un creds.update sin clave no debe reintentar');
  listeners[0]({ myAppStateKeyId: 'AAAAAFuG' });
  assert.deepEqual(resyncCalls, [{ cols: ['critical_unblock_low', 'regular_low'], init: false }]);
  assert.equal(blocked.size, 0);
  listeners[0]({ myAppStateKeyId: 'AAAAAFuH' });
  assert.equal(resyncCalls.length, 1, 'sin colecciones bloqueadas no debe reintentar');
  assert.ok(logs.some(l => l.e === 'key_arrived'));

  // 4. Pedido de la clave al teléfono: mensaje «peer» a nuestro número, tipo APP_STATE_SYNC_KEY_REQUEST, con espera por clave
  const requestSrc = slice(recvSrc, 'messages-recv.js', 'const CONECTAIA_KEY_REQUEST_COOLDOWN_MS', 'if (sock.conectaiaAppStateHooks)');
  assert.match(recvSrc, /sock\.conectaiaAppStateHooks\.requestKeys = requestAppStateSyncKeys/);
  assert.match(chatsSrc, /conectaiaAppStateHooks,\n/);
  const relayed: any[] = [];
  const reqLogs: any[] = [];
  const requestAppStateSyncKeys = new Function(
    'authState', 'relayMessage', 'proto', 'jidNormalizedUser', 'Boom', 'appstateLog',
    `${requestSrc}; return requestAppStateSyncKeys;`,
  )(
    { creds: { me: { id: '56912345678:12@s.whatsapp.net' } } },
    async (jid: string, msg: any, opts: any) => { relayed.push({ jid, msg, opts }); return 'MSG1'; },
    proto, jidNormalizedUser, Boom, (e: string, f: any) => reqLogs.push({ e, ...f }),
  );
  const realNow = Date.now;
  let now = 1_800_000_000_000;
  Date.now = () => now;
  try {
    assert.equal(await requestAppStateSyncKeys(['AAAAAFuG', 'AAAAAFuG']), 'MSG1');
    assert.equal(relayed.length, 1);
    const { jid, msg, opts } = relayed[0];
    assert.equal(jid, '56912345678@s.whatsapp.net');
    assert.equal(opts.additionalAttributes.category, 'peer');
    assert.equal(opts.additionalAttributes.push_priority, 'high_force');
    assert.equal(msg.protocolMessage.type, proto.Message.ProtocolMessage.Type.APP_STATE_SYNC_KEY_REQUEST);
    // pasa por protobuf como lo mandaría relayMessage
    const wire = proto.Message.decode(proto.Message.encode(msg).finish());
    const ids = wire.protocolMessage.appStateSyncKeyRequest.keyIds;
    assert.equal(ids.length, 1);
    assert.equal(Buffer.from(ids[0].keyId).toString('base64'), 'AAAAAFuG');
    // otra vez antes de 10 minutos: no se repite
    assert.equal(await requestAppStateSyncKeys(['AAAAAFuG']), undefined);
    assert.equal(relayed.length, 1);
    assert.ok(reqLogs.some(l => l.e === 'key_request_skipped'));
    // pasados 10 minutos sí
    now += 10 * 60 * 1000;
    await requestAppStateSyncKeys(['AAAAAFuG']);
    assert.equal(relayed.length, 2);
  } finally {
    Date.now = realNow;
  }
  // sin sesión no manda nada
  const noAuth = new Function('authState', 'relayMessage', 'proto', 'jidNormalizedUser', 'Boom', 'appstateLog',
    `${requestSrc}; return requestAppStateSyncKeys;`)({ creds: {} }, async () => 'X', proto, jidNormalizedUser, Boom, () => {});
  await assert.rejects(() => noAuth(['AAAAAFuG']), /Not authenticated/);

  console.log('OK baileys-appstate-key-request');
}

main().catch((e) => { console.error('FAIL', e?.message ?? e); process.exit(1); });
