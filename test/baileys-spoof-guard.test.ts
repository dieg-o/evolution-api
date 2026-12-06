/**
 * conectaia — backport de GHSA-qvv5-jq5g-4cgg / CVE-2026-48063 (Baileys commit 3beb08ee, fix oficial en 7.0.0-rc12).
 * Un protocolMessage «solo-propio» (HISTORY_SYNC_NOTIFICATION, APP_STATE_SYNC_KEY_SHARE, LID_MIGRATION_MAPPING_SYNC,
 * PEER_DATA_OPERATION_REQUEST_RESPONSE_MESSAGE) recibido con `key.fromMe=false` debe DESCARTARSE sin ningún efecto; los mismos mensajes
 * con fromMe=true siguen funcionando y los protocolMessage legítimos de terceros (REVOKE, MESSAGE_EDIT, EPHEMERAL_SETTING) no se tocan.
 *
 * Ejecutar: npx tsx test/baileys-spoof-guard.test.ts            (usa node_modules/baileys, es decir, con el patch aplicado)
 *           BAILEYS_DIR=/ruta/a/baileys-sin-parche npx tsx test/baileys-spoof-guard.test.ts   (debe FALLAR: demuestra que el test detecta el hueco)
 */
import assert from 'node:assert/strict';
import path from 'node:path';

(async () => {
const DIR = path.resolve(process.env.BAILEYS_DIR ?? 'node_modules/baileys');
const { default: processMessage } = await import(path.join(DIR, 'lib/Utils/process-message.js'));
const { proto } = await import(path.join(DIR, 'lib/index.js'));
const T = proto.Message.ProtocolMessage.Type;

const OTHER = '56911117833@s.whatsapp.net';
function harness() {
  const calls: string[] = [];
  const warns: string[] = [];
  const ctx = {
    shouldProcessHistoryMsg: true,
    placeholderResendCache: { del: async () => { calls.push('placeholderResendCache.del'); }, get: () => undefined, set: async () => {} },
    ev: { emit: (e: string) => { calls.push(`ev.emit:${e}`); } },
    creds: { me: { id: '56900000000:1@s.whatsapp.net' }, processedHistoryMessages: [] },
    signalRepository: {
      lidMapping: { storeLIDPNMappings: async () => { calls.push('lidMapping.store'); } },
      migrateSession: async () => { calls.push('migrateSession'); },
    },
    keyStore: { transaction: async (fn: () => Promise<void>) => { calls.push('keyStore.transaction'); await fn(); }, set: async () => { calls.push('keyStore.set'); } },
    logger: { info: () => { calls.push('logger.info'); }, debug: () => {}, error: () => {}, trace: () => {}, child() { return this; },
      warn: (_o: unknown, m?: string) => { warns.push(String(m)); } },
    options: {},
    getMessage: async () => undefined,
  };
  return { ctx, calls, warns };
}
const msg = (fromMe: boolean, protocolMessage: Record<string, unknown>) =>
  proto.WebMessageInfo.fromObject({ key: { remoteJid: OTHER, fromMe, id: 'MSG1' }, messageTimestamp: 1700000000, message: { protocolMessage } });

const lidPayload = Buffer.from(proto.LIDMigrationMappingSyncPayload.encode(proto.LIDMigrationMappingSyncPayload.fromObject({
  pnToLidMappings: [{ pn: 56911117833, assignedLid: 99887766554433 }], chatDbMigrationTimestamp: 1,
})).finish());

const SELF_ONLY: Array<[string, Record<string, unknown>]> = [
  ['HISTORY_SYNC_NOTIFICATION', { type: T.HISTORY_SYNC_NOTIFICATION, historySyncNotification: { syncType: proto.HistorySync.HistorySyncType.INITIAL_BOOTSTRAP, directPath: '/x', mediaKey: Buffer.alloc(32), fileEncSha256: Buffer.alloc(32), fileSha256: Buffer.alloc(32), fileLength: 1 } }],
  ['APP_STATE_SYNC_KEY_SHARE', { type: T.APP_STATE_SYNC_KEY_SHARE, appStateSyncKeyShare: { keys: [{ keyId: { keyId: Buffer.from('AAAAAAAA') }, keyData: { keyData: Buffer.alloc(32, 7), timestamp: 1 } }] } }],
  ['LID_MIGRATION_MAPPING_SYNC', { type: T.LID_MIGRATION_MAPPING_SYNC, lidMigrationMappingSyncMessage: { encodedMappingPayload: lidPayload } }],
  ['PEER_DATA_OPERATION_REQUEST_RESPONSE_MESSAGE', { type: T.PEER_DATA_OPERATION_REQUEST_RESPONSE_MESSAGE, peerDataOperationRequestResponseMessage: { stanzaId: 'REQ1', peerDataOperationResult: [] } }],
];

let failed = 0;
async function t(name: string, fn: () => Promise<void>) {
  try { await fn(); console.log('ok  -', name); } catch (e) { failed++; console.log('FAIL-', name, '\n     ', (e as Error).message.split('\n')[0]); }
}

for (const [name, pm] of SELF_ONLY) {
  await t(`${name} de otro remitente (fromMe=false): descartado, sin NINGÚN efecto, con aviso`, async () => {
    const h = harness();
    try { await processMessage(msg(false, pm), h.ctx); } catch { /* sin parche puede explotar al descargar historial: igual cuenta como fallo abajo */ }
    assert.deepEqual(h.calls, [], `efectos de un mensaje falsificado: ${h.calls.join(', ')}`);
    assert.ok(h.warns.some((w) => /dropping spoofed self-only protocolMessage/.test(w)), 'falta el aviso de descarte');
  });
  await t(`${name} propio (fromMe=true): se sigue procesando`, async () => {
    const h = harness();
    try { await processMessage(msg(true, pm), h.ctx); } catch { /* el historial intenta descargar de la red */ }
    assert.ok(h.calls.length > 0, 'un mensaje propio legítimo no produjo ningún efecto: el guard es demasiado ancho');
    assert.ok(!h.warns.some((w) => /dropping spoofed/.test(w)));
  });
}

await t('REVOKE de otro remitente (legítimo) NO se descarta: emite messages.update', async () => {
  const h = harness();
  await processMessage(msg(false, { type: T.REVOKE, key: { id: 'TARGET', remoteJid: OTHER } }), h.ctx);
  assert.ok(h.calls.includes('ev.emit:messages.update'));
});
await t('MESSAGE_EDIT de otro remitente (legítimo) NO se descarta', async () => {
  const h = harness();
  await processMessage(msg(false, { type: T.MESSAGE_EDIT, key: { id: 'TARGET', remoteJid: OTHER }, editedMessage: { conversation: 'editado' }, timestampMs: 1700000000000 }), h.ctx);
  assert.ok(h.calls.includes('ev.emit:messages.update'));
});
await t('EPHEMERAL_SETTING de otro remitente (legítimo) NO se descarta: emite chats.update', async () => {
  const h = harness();
  await processMessage(msg(false, { type: T.EPHEMERAL_SETTING, ephemeralExpiration: 86400 }), h.ctx);
  assert.ok(h.calls.includes('ev.emit:chats.update'));
  assert.ok(!h.warns.some((w) => /dropping spoofed/.test(w)));
});

if (failed) { console.error(`\n${failed} prueba(s) FALLARON`); process.exit(1); }
console.log('\ntodas las pruebas pasaron');

})().catch((e) => { console.error(e); process.exit(1); });
