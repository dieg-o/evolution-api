/**
 * conectaia — recibos de lectura de GRUPOS → webhook MESSAGES_UPDATE (TD-INBOX-PHONE-READ-003).
 *
 * Ejecutar: npx tsx test/conectaia-group-receipts.test.ts   (sin red, sin DB).
 * Forma REAL de Baileys 7.0.0-rc.9 (lib/Socket/messages-recv.js, handleReceipt):
 *   { key: { remoteJid, id, fromMe, participant }, receipt: { userJid, readTimestamp | receiptTimestamp } }
 */
import assert from 'node:assert/strict';

import { groupReadReceiptEntries } from '../src/utils/conectaia-group-receipts';

const G = '120363000000000000@g.us';

// Lectura en un grupo → una entrada por id, con la forma plana del webhook y la marca del grupo.
assert.deepEqual(
  groupReadReceiptEntries(
    [
      { key: { remoteJid: G, id: 'A1', fromMe: true, participant: '111@lid' }, receipt: { userJid: '999@s.whatsapp.net', readTimestamp: 1797781000 } },
      { key: { remoteJid: G, id: 'A2', fromMe: true, participant: '111@lid' }, receipt: { userJid: '999@s.whatsapp.net', readTimestamp: 1797781000 } },
    ],
    'org_x',
  ),
  [
    { keyId: 'A1', remoteJid: G, fromMe: true, participant: '111@lid', status: 'READ', instanceId: 'org_x', conectaiaReceipt: 'group', readerJid: '999@s.whatsapp.net', readTimestamp: 1797781000 },
    { keyId: 'A2', remoteJid: G, fromMe: true, participant: '111@lid', status: 'READ', instanceId: 'org_x', conectaiaReceipt: 'group', readerJid: '999@s.whatsapp.net', readTimestamp: 1797781000 },
  ],
);

// «Entregado», chats que no son grupo, sin id y repetidos → nada / una sola vez.
assert.deepEqual(
  groupReadReceiptEntries(
    [
      { key: { remoteJid: G, id: 'B1' }, receipt: { userJid: '1@s.whatsapp.net', receiptTimestamp: 1 } as never },
      { key: { remoteJid: '56911112222@s.whatsapp.net', id: 'B2' }, receipt: { userJid: '1@s.whatsapp.net', readTimestamp: 5 } },
      { key: { remoteJid: 'status@broadcast', id: 'B3' }, receipt: { userJid: '1@s.whatsapp.net', readTimestamp: 5 } },
      { key: { remoteJid: G }, receipt: { readTimestamp: 5 } },
      null,
      { key: { remoteJid: G, id: 'B4' }, receipt: { userJid: '1@s.whatsapp.net', readTimestamp: 5 } },
      { key: { remoteJid: G, id: 'B4' }, receipt: { userJid: '1@s.whatsapp.net', readTimestamp: 6 } },
    ],
    'org_x',
  ).map((e) => e.keyId),
  ['B4'],
);

// readTimestamp como Long de protobufjs.
assert.equal(
  groupReadReceiptEntries([{ key: { remoteJid: G, id: 'C1' }, receipt: { readTimestamp: { toNumber: () => 42 } as never } }], 'o')[0]
    .readTimestamp,
  42,
);

console.log('conectaia-group-receipts: OK');
