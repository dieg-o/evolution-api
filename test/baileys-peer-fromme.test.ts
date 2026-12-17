/**
 * conectaia (TD-EVO-PEER-FROMME-001) — los mensajes «peer» que el teléfono manda a sus propios dispositivos (clave de agenda/app-state,
 * historial, respuesta de recuperación) llegan con `from` = nuestra cuenta y SIN `recipient`. Baileys 7.2.x los marca fromMe=true; rc.9 no.
 * Con el filtro anti-suplantación (baileys-spoof-guard, backport del 6 dic) eso hacía que TODA clave nueva de agenda se descartara.
 *
 * Ejecutar: npx tsx test/baileys-peer-fromme.test.ts
 *           BAILEYS_DIR=/ruta/a/baileys-con-patch-.15 npx tsx test/baileys-peer-fromme.test.ts   (debe FALLAR)
 */
import assert from 'node:assert/strict';
import path from 'node:path';

(async () => {
const DIR = path.resolve(process.env.BAILEYS_DIR ?? 'node_modules/baileys');
const { decodeMessageNode } = await import(path.join(DIR, 'lib/Utils/decode-wa-message.js'));
const { default: processMessage } = await import(path.join(DIR, 'lib/Utils/process-message.js'));
const { proto } = await import(path.join(DIR, 'lib/index.js'));

const ME = '56900000000:94@s.whatsapp.net';
const ME_LID = '11122233344455:94@lid';
const node = (attrs: Record<string, string>) => ({ tag: 'message', attrs: { id: 'ID1', t: '1700000000', type: 'text', ...attrs }, content: [] });

let failed = 0;
async function t(name: string, fn: () => Promise<void> | void) {
  try { await fn(); console.log('ok  -', name); } catch (e) { failed++; console.log('FAIL-', name, '\n     ', (e as Error).message.split('\n')[0]); }
}

await t('peer desde el teléfono (PN, sin recipient) => fromMe=true', () => {
  const { fullMessage } = decodeMessageNode(node({ from: '56900000000@s.whatsapp.net', category: 'peer' }), ME, ME_LID);
  assert.equal(fullMessage.key.fromMe, true);
});
await t('peer desde el teléfono (LID, sin recipient) => fromMe=true', () => {
  const { fullMessage } = decodeMessageNode(node({ from: '11122233344455@lid', category: 'peer' }), ME, ME_LID);
  assert.equal(fullMessage.key.fromMe, true);
});
await t('mensaje de otra persona => fromMe=false (sin cambio)', () => {
  const { fullMessage } = decodeMessageNode(node({ from: '56911117833@s.whatsapp.net' }), ME, ME_LID);
  assert.equal(fullMessage.key.fromMe, false);
});
await t('mensaje propio enviado a otro (con recipient) => fromMe=true (sin cambio)', () => {
  const { fullMessage } = decodeMessageNode(node({ from: '56900000000@s.whatsapp.net', recipient: '56911117833@s.whatsapp.net' }), ME, ME_LID);
  assert.equal(fullMessage.key.fromMe, true);
});
await t('clave de agenda que manda el teléfono se GUARDA (decode + processMessage)', async () => {
  const { fullMessage } = decodeMessageNode(node({ from: '56900000000@s.whatsapp.net', category: 'peer' }), ME, ME_LID);
  const msg = proto.WebMessageInfo.fromObject({ ...fullMessage, message: { protocolMessage: {
    type: proto.Message.ProtocolMessage.Type.APP_STATE_SYNC_KEY_SHARE,
    appStateSyncKeyShare: { keys: [{ keyId: { keyId: Buffer.from('000000005b86', 'hex') }, keyData: { keyData: Buffer.alloc(32, 7), timestamp: 1 } }] },
  } } });
  const saved: string[] = [];
  const emitted: string[] = [];
  await processMessage(msg, {
    shouldProcessHistoryMsg: false, placeholderResendCache: { del: async () => {}, get: () => undefined, set: async () => {} },
    ev: { emit: (e: string, d: any) => { emitted.push(`${e}:${d?.myAppStateKeyId ?? ''}`); } },
    creds: { me: { id: ME, lid: ME_LID }, processedHistoryMessages: [] },
    signalRepository: { lidMapping: { storeLIDPNMappings: async () => {} }, migrateSession: async () => {} },
    keyStore: { transaction: async (fn: () => Promise<void>) => { await fn(); }, set: async (d: any) => { saved.push(...Object.keys(d['app-state-sync-key'] ?? {})); } },
    logger: { info() {}, debug() {}, error() {}, trace() {}, warn() {}, child() { return this; } },
    options: {}, getMessage: async () => undefined,
  });
  assert.deepEqual(saved, ['AAAAAFuG']);
  assert.ok(emitted.includes('creds.update:AAAAAFuG'));
});

if (failed) { console.error(`\n${failed} prueba(s) FALLARON`); process.exit(1); }
console.log('\ntodas las pruebas pasaron');
})().catch((e) => { console.error(e); process.exit(1); });
